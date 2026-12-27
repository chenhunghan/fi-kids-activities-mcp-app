/** Requests for the events leave from the Worker's `fetch` handler, which is in Finland, and not from the object. */
import { type ClientRequest, request } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Alone, Gate, HOUR } from "../../src/data/gate.ts";
import { NoAnswer } from "../../src/data/send.ts";
import { type Relay, relayed, through } from "../../src/worker/relay.ts";
import { call } from "../support/computer.ts";
import { server } from "../support/server.ts";
import { memory, until } from "../support/setup.ts";

vi.mock("cloudflare:workers", () => ({ waitUntil: () => undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PAGE = "https://api.hel.fi/a";
const LIMITS = { ms: 20_000, bytes: 1000, again: () => true };
const HELSINKI = { id: "helsinki", name: "Helsinki", most: 9 };
const gone = () => Promise.reject(new Error("The handler is gone"));
/** As Cloudflare gives it to the object */
function given(send: Relay) {
  const letGo = vi.fn();
  const given = vi.fn();
  return { letGo, given, relay: Object.assign((...r: Parameters<Relay>) => send(...r), { [Symbol.dispose]: given, dup: () => Object.assign((...r: Parameters<Relay>) => send(...r), { [Symbol.dispose]: letGo }) }) as Relay };
}
/** An answer that breaks off after its first bytes */
const broken = (status = 200) => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode("ha")), c.error(new Error("gone"))) }), { status });
const by = (send: Relay, run: () => Promise<{ body: string }>) => through(given(send).relay, async () => new Response((await run()).body)).then((r) => r.text());
const urls = (at: Awaited<ReturnType<typeof server>>) => at.hosts.heard.map((h) => `https://${h.host}${h.path}`).sort();

describe("on the built server", () => {
  test.each(["auto", "legacy"] as const)("every request leaves from the handler, also while the answer is streamed (%s)", async (mode) => {
    const at = await server({ lasts: Infinity });
    const client = await at.assistant(undefined, { versionNegotiation: { mode } });
    for (const [name, args] of [["find", {}], ["venue_news", {}], ["hobbies", {}], ["places", { area: "Kallio" }]] as const) expect(await call(client, name, args)).not.toContain("NOT ALL");
    expect(at.hosts.heard.length).toBeGreaterThan(20);
    expect(at.logs.sort()).toEqual(urls(at));
  });

  test("once the handler is gone, the rest is asked from the object, each once", async () => {
    const [at, other] = [await server({ lasts: 3 }), await server()];
    const answers = await Promise.all([at, other].map(async (s) => call(await s.assistant(), "find", {})));
    expect(answers[0]!.replace(/\d\d:\d\d in Finland/g, "")).toBe(answers[1]!.replace(/\d\d:\d\d in Finland/g, ""));
    expect(at.logs).toHaveLength(3);
    expect(urls(at)).toEqual(urls(other));
  });

  test.each([
    ["find", {}, /linkedevents/, "http"],
    ["find", {}, /lapsiperheille/, "http"],
    ["venue_news", {}, /ajankohtaista/, "http"],
    ["hobbies", {}, /Course/, "http"],
    ["places", { area: "Kallio" }, /servicemap/, "Kallio"],
  ] as const)("an assistant that hangs up during kids_%s %j doesn't make %s asked for twice", async (name, args, slow, found) => {
    const mode = name === "find" ? "legacy" : "auto";
    const at = await server({ lasts: Infinity });
    const { access_token } = await at.connect();
    let go = (): void => undefined;
    const held = new Promise<undefined>((resolve) => (go = () => resolve(undefined)));
    at.hosts.instead = (h) => (slow.test(h.path) ? held : undefined);
    // Past Miniflare, on a connection of its own. The token is for the server's usual address
    const direct = await at.direct();
    let left: ClientRequest | undefined;
    const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
    const transport = new StreamableHTTPClientTransport(new URL("/mcp", at.origin), {
      requestInit: { headers: { Authorization: `Bearer ${access_token}` } },
      fetch: async (url, init) => {
        if (!String(init?.body).includes('"tools/call"')) return fetch(url, init);
        left = request(new URL("/mcp", direct).href, { method: "POST", headers: { ...Object.fromEntries(new Headers(init!.headers)), Host: new URL(at.origin).host } }).on("error", () => undefined);
        left.end(init!.body);
        return new Promise(() => undefined);
      },
    });
    await client.connect(transport);
    void client.callTool({ name: `kids_${name}`, arguments: args }).catch(() => undefined);
    await until("the service to be asked", () => at.hosts.heard.some((h) => slow.test(h.path)));
    left!.socket!.resetAndDestroy();
    // Long enough for the server to notice
    await new Promise((r) => setTimeout(r, 300));
    const second = call(await at.assistant(access_token), name, args);
    go();
    expect(await second).toContain(found);
    expect(await second).not.toContain("NOT ALL");
    expect(new Set(urls(at)).size).toBe(at.hosts.heard.length);
  });

  test("the version before can still ask while an update is under way", async () => {
    const at = await server();
    const objects = await at.mf.getDurableObjectNamespace("ACTIVITIES");
    const object = objects.get(objects.idFromName("owner"));
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "kids_places", arguments: { area: "Kallio" } } });
    const answer = await object.fetch(`${at.origin}/mcp`, { method: "POST", body, headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" } });
    expect(await answer.text()).toContain("Kallio");
    expect(at.hosts.heard.length).toBeGreaterThan(0);
  });
});

describe("the relay", () => {
  test("whoever waits for what another one asked gets it, though that one's handler is gone", async () => {
    vi.stubGlobal("fetch", async () => new Response("from the object"));
    let last: Promise<unknown> = Promise.resolve();
    const alone: Alone = (_, run) => {
      const next = last.then(run);
      last = next.catch(() => undefined);
      return next;
    };
    const { kept } = memory();
    const gate = new Gate(kept, relayed, alone);
    const question = () => gate.keep(HELSINKI, "page", () => gate.ask(HELSINKI, PAGE, LIMITS), () => HOUR);
    let leave = () => {};
    const left = new Promise<void>((resolve) => (leave = resolve));
    const second = vi.fn(async () => new Response("from the second"));
    const answers = Promise.all([by(async () => left.then(gone), question), by(second, question)]);
    leave();
    expect(await answers).toEqual(["from the object", "from the object"]);
    expect(second).not.toHaveBeenCalled();
  });

  test("an answer that breaks off with its handler is asked for again, once", async () => {
    const direct = vi.fn(async () => new Response("whole"));
    vi.stubGlobal("fetch", direct);
    let there = true;
    const relay: Relay = async (url) => {
      if (url) return broken();
      return there ? undefined : gone();
    };
    // The service's own fault: that's no answer
    await expect(by(relay, () => relayed(PAGE, LIMITS))).rejects.toBeInstanceOf(NoAnswer);
    expect(direct).not.toHaveBeenCalled();
    there = false;
    expect(await by(relay, () => relayed(PAGE, LIMITS))).toBe("whole");
    expect(direct).toHaveBeenCalledOnce();
  });

  test.each([403, 429])("a %i whose page was lost with the handler is still a no, and nothing is asked again", async (status) => {
    const direct = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", direct);
    const gate = new Gate(memory().kept, relayed, (_, run) => run());
    const handler = vi.fn(async (url?: string) => (url ? broken(status) : gone()));
    for (let i = 0; i < 2; i++) await expect(by(handler, () => gate.ask(HELSINKI, PAGE, LIMITS))).rejects.toThrow("Helsinki turned this server's request away.");
    expect(handler).toHaveBeenCalledOnce();
    expect(direct).not.toHaveBeenCalled();
  });

  test("what's asked for again counts, and the limit holds for it too", async () => {
    const direct = vi.fn(async () => new Response("from the object"));
    vi.stubGlobal("fetch", direct);
    const gate = new Gate(memory().kept, relayed, (_, run) => run());
    const ask = () => by(gone, () => gate.ask({ ...HELSINKI, most: 3 }, PAGE, LIMITS));
    expect(await ask()).toBe("from the object");
    // Only one more is allowed, and that one is lost
    await expect(ask()).rejects.toThrow("Helsinki didn't answer.");
    expect(direct).toHaveBeenCalledOnce();
  });

  test("no answer, and one that's too long, are that, and no reason to ask again", async () => {
    const direct = vi.fn();
    vi.stubGlobal("fetch", direct);
    for (const answer of [undefined, new Response("x".repeat(LIMITS.bytes + 1))]) await expect(by(async (url) => (url ? answer : undefined), () => relayed(PAGE, LIMITS))).rejects.toBeInstanceOf(NoAnswer);
    expect(direct).not.toHaveBeenCalled();
  });

  test("a handler that's lost without a word keeps nobody waiting, and isn't asked again", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => new Response("from the object"));
    const lost = vi.fn(() => new Promise<never>(() => undefined));
    const said = by(lost, async () => {
      await relayed(PAGE, LIMITS);
      return relayed(PAGE, LIMITS);
    });
    await vi.advanceTimersByTimeAsync(LIMITS.ms + 5000);
    expect(await said).toBe("from the object");
    // The page, and whether it's still there
    expect(lost).toHaveBeenCalledTimes(2);
  });

  test("is kept until a streamed answer has ended, and then given back", async () => {
    const { relay, letGo, given: first } = given(async () => new Response("late"));
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    const answer = await through(relay, async () => {
      const { readable, writable } = new TransformStream();
      void (async () => {
        await held;
        const { body } = await relayed(PAGE, LIMITS);
        const writer = writable.getWriter();
        await writer.write(new TextEncoder().encode(body));
        await writer.close();
      })();
      return new Response(readable, { status: 201, headers: { "X-A": "b" } });
    });
    expect([answer.status, answer.headers.get("X-A")]).toEqual([201, "b"]);
    expect(first).toHaveBeenCalledOnce();
    expect(letGo).not.toHaveBeenCalled();
    go();
    expect(await answer.text()).toBe("late");
    expect(letGo).toHaveBeenCalledOnce();

    // An assistant that hangs up, at once and once something is there for it
    for (const ms of [0, 5]) {
      const left = given(async () => undefined);
      const endless = await through(left.relay, async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) })));
      if (ms) await new Promise((r) => setTimeout(r, ms));
      await endless.body!.cancel();
      expect(left.letGo).toHaveBeenCalledOnce();
    }

    // … but not before what's on its way is there
    vi.stubGlobal("fetch", async () => new Response("from the object"));
    let arrive = () => {};
    const busy = given(() => new Promise((resolve) => (arrive = () => resolve(new Response("from the handler")))));
    let work: Promise<string[]> | undefined;
    const answered = await through(busy.relay, async () => {
      work = (async () => [(await relayed(PAGE, LIMITS)).body, (await relayed(PAGE, LIMITS)).body])();
      return new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) }));
    });
    await answered.body!.cancel();
    expect(busy.letGo).not.toHaveBeenCalled();
    arrive();
    // The next one has no handler any more
    expect(await work).toEqual(["from the handler", "from the object"]);
    expect(busy.letGo).toHaveBeenCalledOnce();

    const other = given(async () => undefined);
    await through(other.relay, async () => new Response(null, { status: 202 }));
    await expect(through(other.relay, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(other.letGo).toHaveBeenCalledTimes(2);
  });
});
