/** What assistants meet: OAuth, the tools, and the same answers as from a person's own computer. */
import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { FakeHosts } from "../emulator/hosts.ts";
import { ESPOO } from "../emulator/hosts.ts";
import { call, computer } from "../support/computer.ts";
import { field, PIN, server } from "../support/server.ts";
import { onDisk } from "../support/setup.ts";
import { addDays, dateOf, weekday } from "../../src/when.ts";

/** The whole weekend that the samples are around, whatever day it is */
const TODAY = dateOf(Date.now());
const SATURDAY = addDays(TODAY, 5 - weekday(TODAY) + (weekday(TODAY) > 4 ? 7 : 0));
const SUNDAY = addDays(SATURDAY, 1);

const mcp = (origin: string, headers: Record<string, string> = {}) =>
  fetch(`${origin}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });

describe("connecting", () => {
  test("nobody gets in without a token, and everyone hears where to get one", async () => {
    const at = await server();
    const res = await mcp(at.origin, { "X-Connected": "made-up" });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("resource_metadata");
    const metadata = (await (await fetch(`${at.origin}/.well-known/oauth-authorization-server`)).json()) as { registration_endpoint: string };
    expect(metadata.registration_endpoint).toBe(`${at.origin}/register`);
    expect((await at.get("/nothing")).status).toBe(404);
    expect(await (await at.get("/muse.md")).text()).toContain(`${at.origin}/mcp`);
  });

  test("another browser can't allow what this one was asked, and a second press connects nothing more", async () => {
    const at = await server();
    const app = await at.asking();
    const id = field(await (await at.get(app.page)).text(), "id");
    const cookies = new Map(at.cookies);
    at.cookies.clear();
    expect((await at.send("/authorize", { id, pin: PIN })).status).toBe(400);
    const answers = await Promise.all([1, 2].map(async () => (await at.get("/authorize", { method: "POST", body: new URLSearchParams({ id, pin: PIN }), headers: { Cookie: [...cookies].map((c) => c.join("=")).join("; ") } })).status));
    expect(answers.sort()).toEqual([200, 409]);
    await at.open();
    expect([...(await (await at.get("/settings?show=assistants")).text()).matchAll(/class="pick"/g)]).toHaveLength(1);
  });

  test("a disconnected assistant is out at once, also with tokens it still has", async () => {
    const at = await server();
    const app = await at.connect();
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(200);
    await at.open();
    const id = /app=([^"]+)"/.exec(await (await at.get("/settings?show=assistants")).text())![1]!;
    await at.send("/settings", { action: "disconnect", app: id });
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(401);
    expect((await app.renew(app.refresh_token)).ok).toBe(false);
  });

  test("a renewal that brings a disconnected assistant back in the OAuth library's storage doesn't let it in", async () => {
    const at = await server();
    const [gone, other] = [await at.connect(), await at.connect()];
    // Only what the object remembers, as if the library's own deletion had been overwritten
    const namespace = await at.mf.getDurableObjectNamespace("ACTIVITIES");
    const object = namespace.get(namespace.idFromName("owner")) as unknown as { disconnect(grant: string): Promise<void> };
    await object.disconnect(gone.access_token.split(":")[1]!);
    const status = async (app: typeof gone) => [(await mcp(at.origin, { Authorization: `Bearer ${app.access_token}`, "X-Connected": "another" })).status, (await app.renew(app.refresh_token)).status];
    expect([await status(gone), await status(other)]).toEqual([[401, 400], [200, 200]]);
  });

  test("behind the sign-in, the object gets every Mcp- header, but no token and no cookie", async () => {
    const at = await server({ tells: true });
    const { access_token } = await at.connect();
    const res = await mcp(at.origin, { Authorization: `Bearer ${access_token}`, Cookie: "a=b", "X-Connected": "made-up", "X-Other": "1", "Last-Event-ID": "1", "MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/list", "Mcp-Not-Yet-Known": "1" });
    expect(res.status).toBe(200);
    const got = JSON.parse(res.headers.get("X-Got")!) as Record<string, string>;
    for (const name of ["authorization", "cookie"]) expect(got).not.toHaveProperty(name);
    expect(got).toEqual({ accept: "application/json, text/event-stream", "content-type": "application/json", "last-event-id": "1", "mcp-protocol-version": "2025-11-25", "mcp-method": "tools/list", "mcp-not-yet-known": "1", "x-connected": access_token.split(":")[1] });
  });

  test("few apps can register, and errors lead only to addresses that are known", async () => {
    const at = await server();
    for (let i = 0; i < 5; i++) await at.register();
    await expect(at.register()).rejects.toThrow("429");
    const odd = await at.get("/authorize?client_id=none&redirect_uri=https://evil.example/&response_type=code");
    expect([odd.status, odd.headers.get("Location")]).toEqual([400, null]);
  });

  test("plain HTTP is moved to HTTPS, except on the developer's own computer", async () => {
    const at = await server();
    const res = await at.mf.dispatchFetch("http://kids.example.workers.dev/settings?a=1", { redirect: "manual" });
    expect([res.status, res.headers.get("Location")]).toEqual([308, "https://kids.example.workers.dev/settings?a=1"]);
    expect((await at.mf.dispatchFetch("https://a_b.example/")).status).toBe(404);
  });
});

const WEEKEND = { from: SATURDAY, to: SUNDAY };
/** Every tool with what matters about its arguments. Some find nothing, and some aren't right. */
const QUESTIONS: [name: string, args: Record<string, unknown>][] = [
  ["find", {}],
  ["find", WEEKEND],
  ["find", { ...WEEKEND, area: "Kallio", age: 4 }],
  ["find", { ...WEEKEND, free_only: true, words: "kirjasto", page: 1 }],
  ["find", { when: "", from: SATURDAY, to: null, area: "", age: "", free_only: null, words: "", page: null }],
  ["find", { ...WEEKEND, area: "Tampere" }],
  ["find", { ...WEEKEND, words: "lohikäärme" }],
  ["find", { when: "someday" }],
  ["find", { age: 18 }],
  ["event", { id: "espooevents:workshop" }],
  ["event", { id: "ham:501" }],
  ["event", { id: "museot:701" }],
  ["event", { id: "helsinki:gone" }],
  ["event", { id: "../user" }],
  ["venue_news", {}],
  ["venue_news", { venue: "Kiasma", days: 1 }],
  ["venue_news", { venue: "Louvre" }],
  ["hobbies", {}],
  ["hobbies", { area: "Kallio", age: 8, words: "sirkus", free_only: false, starts_from: SATURDAY }],
  ["hobbies", { area: "", age: "", words: "", free_only: null, starts_from: "", page: null }],
  ["hobbies", { area: "Vantaa" }],
  ["places", { area: "Kallio" }],
  ["places", { area: "Tapiola, Espoo", kind: "library", day: SATURDAY }],
  ["places", { area: "Kallio", kind: "", day: "" }],
  ["places", { area: "Keksitynkatu 1" }],
  ["places", {}],
];
const answerOf = async (client: Client, name: string, args: Record<string, unknown>) => {
  const { content, isError } = (await client.callTool({ name: `kids_${name}`, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  // This moment isn't the same for both on a slow computer
  return { name, args, isError: isError === true, text: content.map((c) => c.text.replace(/\b([Rr]ead|after) \d\d:\d\d/g, "$1")) };
};

describe("the same as on a person's own computer", () => {
  test("all tools, with the same answers and the same requests", async () => {
    const [here, there] = [await computer(), await server()];
    const [mine, theirs] = [await here.assistant(), await there.assistant()];
    const { tools } = await mine.listTools();
    expect((await theirs.listTools()).tools).toEqual(tools);
    expect(new Set(QUESTIONS.map(([name]) => `kids_${name}`))).toEqual(new Set(tools.map((t) => t.name)));
    for (const t of tools) expect(t.annotations, t.name).toEqual({ readOnlyHint: true, openWorldHint: true });
    for (const [name, args] of QUESTIONS) {
      const [a, b] = await Promise.all([answerOf(mine, name, args), answerOf(theirs, name, args)]);
      expect(b).toEqual(a);
    }
    expect((await answerOf(theirs, ...QUESTIONS[1]!)).text[0]).toContain("Keppihevosajelua");
    const heard = (hosts: FakeHosts) => hosts.heard.map((h) => `${h.method} ${h.host}${h.path} ${h.headers["user-agent"]} ${h.headers["accept"]}`).sort();
    expect(heard(there.hosts)).toEqual(heard(here.hosts));
    // Which days, and never which place, age or word
    for (const h of [...here.hosts.heard, ...there.hosts.heard]) {
      expect(decodeURIComponent(h.path)).not.toMatch(/kallio|kirjasto|lohik|tapiola|sirkus|keksit/i);
      for (const name of ["origin", "referer", "cookie"]) expect(h.headers).not.toHaveProperty(name);
    }
  });

  test("tells every assistant to be proactive, here and there, and Muse too", async () => {
    const [here, there] = [await computer(), await server()];
    const mine = (await here.assistant()).getInstructions()!;
    expect((await there.assistant()).getInstructions()).toBe(mine);
    expect(mine).toContain("\n- Be proactive. These tools only read, so use them on your own initiative, without asking first. Tell the parent what fits their children without waiting to be asked. Offer a routine, such as ideas for the weekend every Thursday evening.\n");
    const guide = await (await there.get("/muse.md")).text();
    const part = /## Be proactive\n\n([\s\S]+?)\n## /.exec(guide)![1]!;
    for (const said of ["use them on your own initiative, without asking first", "Tell the parent what fits their children without waiting to be asked", "Offer a routine, such as ideas for the weekend every Thursday evening"]) expect(part).toContain(said);
    // Its last step offers one
    expect(guide.slice(guide.indexOf("## Check"))).toContain("offer the routine");
    const { tools } = await (await here.assistant()).listTools();
    // The server gives the list of tools: one in the guide misses what an update adds, and so does an allow-list
    expect(tools.filter(({ name }) => guide.includes(name))).toEqual([]);
    expect(guide).not.toMatch(/allow-?list|\ballow\s+(?:these|it|them|all|the)\b|allowed for good/i);
    for (const text of [mine, guide, JSON.stringify(tools)]) expect(text).not.toMatch(/only (?:when|if|after)[^.]*\bask|just asked|(?:not|never|don't)[^.]*\b(?:routine|schedule|summar)|on (?:its|your) own only/i);
  });

  test("with the newest protocol, and with the one that most assistants still speak", async () => {
    const [here, there] = [await computer(), await server()];
    for (const [mode, version] of [["auto", "2026-07-28"], ["legacy", "2025-11-25"]] as const) {
      for (const client of [await here.assistant({ versionNegotiation: { mode } }), await there.assistant(undefined, { versionNegotiation: { mode } })]) {
        expect(client.getNegotiatedProtocolVersion()).toBe(version);
        expect(await call(client, "find", WEEKEND)).toContain("Keppihevosajelua");
      }
    }
  });

  test("two assistants share what's kept, and what they need at once is asked for once", async () => {
    const at = await server();
    const [one, two] = [await at.assistant(), await at.assistant()];
    const answers = await Promise.all([one, two, one, two].map((c, i) => call(c, "find", { ...WEEKEND, area: "Espoo", age: i })));
    for (const a of answers) expect(a).toContain("Vesirata");
    expect(at.hosts.asked.sort()).toEqual(["espoo", "museot"]);
  });

  test("a tool waits for six answers at once, and no more", async () => {
    const at = await server();
    let [now, most] = [0, 0];
    at.hosts.instead = async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 200));
      now--;
      return undefined;
    };
    expect(await call(await at.assistant(), "find", WEEKEND)).not.toContain("NOT ALL");
    expect(most).toBe(6);
  });

  test("events and a refusal are still there when Cloudflare has ended the server", async () => {
    const at = await server();
    const { access_token } = await at.connect();
    const ask = async (more = {}) => call(await at.assistant(access_token), "find", { ...WEEKEND, area: "Espoo", ...more });
    await ask();
    await at.evict();
    expect(await ask()).toContain("Vesirata");
    expect(at.hosts.asked.sort()).toEqual(["espoo", "museot"]);

    at.hosts.instead = (h) => (h.host === ESPOO ? { status: 429 } : undefined);
    expect(await ask({ to: SATURDAY })).toContain("NOT ALL: Espoo's event service turned this server's request away.");
    at.hosts.instead = () => undefined;
    await at.restart();
    expect(await ask({ to: SATURDAY })).toContain("NOT ALL: Espoo's event service turned this server's request away.");
    expect(await ask()).not.toContain("NOT ALL");
    expect(at.hosts.asked.filter((a) => a === "espoo")).toHaveLength(2);
  });

  test("a service that never answers costs one wait, holds up no other one, and is named", async () => {
    const at = await server();
    let answer = (): void => undefined;
    at.hosts.instead = (h) => (h.host === "kiasma.fi" ? new Promise((done) => (answer = () => done(undefined))) : undefined);
    const client = await at.assistant();
    const start = performance.now();
    const news = call(client, "venue_news");
    expect(await call(client, "venue_news", { venue: "Heureka" })).toContain("Loma tiedekeskuksessa");
    expect(performance.now() - start).toBeLessThan(9_000);
    const text = await news;
    expect(text).toContain("Kiasma: Kiasma didn't answer.");
    expect(text).toContain("Loma tiedekeskuksessa");
    const waited = performance.now() - start;
    expect(waited).toBeGreaterThan(9_500);
    expect(waited).toBeLessThan(18_000);
    const again = performance.now();
    await call(client, "venue_news");
    expect(performance.now() - again).toBeLessThan(5_000);
    answer();
  });
});

test("writes nothing to a log, and nothing about what was asked to the storage", async () => {
  const at = await server();
  const { access_token } = await at.connect();
  const client = await at.assistant(access_token);
  for (const more of [{ words: "lohikäärmesaari" }, { area: "Lauttasaari", age: 7 }]) await call(client, "find", { ...WEEKEND, ...more });
  await call(client, "places", { area: "Lauttasaari" });
  // What usually makes programs write to a log: a wrong token, a wrong PIN, wrong questions, and answers that nobody understands
  await mcp(at.origin, { Authorization: "Bearer wrong" });
  await fetch(`${at.origin}/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: "a:b:c" }) });
  await fetch(`${at.origin}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: "{" });
  await at.send("/settings", { pin: "000000" });
  at.hosts.instead = () => ({ body: "[<html>" });
  await call(client, "find", { from: SATURDAY });
  at.hosts.instead = () => "hang up";
  await call(client, "venue_news");
  expect(at.logs).toEqual([]);

  await at.mf.dispose();
  const saved = onDisk(at.folder);
  // The days are in a name, as the design says
  expect(saved).toContain(`events helsinki ${SATURDAY} ${SUNDAY}`);
  const bytes = (text: string) => Buffer.from(text, "utf8").toString("latin1");
  for (const secret of ["lohikäärme", "Lauttasaari", "lauttasaari", access_token, `"${PIN}"`]) expect(saved, secret).not.toContain(bytes(secret));
});
