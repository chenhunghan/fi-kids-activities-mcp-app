/** Requests for the events leave from the Worker's `fetch` handler, which is in Finland, and not from the object. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Alone, Gate, HOUR } from "../../src/data/gate.ts";
import { NoAnswer } from "../../src/data/send.ts";
import { type Relay, relayed, through } from "../../src/worker/relay.ts";
import { call } from "../support/computer.ts";
import { server } from "../support/server.ts";
import { memory } from "../support/setup.ts";

vi.mock("cloudflare:workers", () => ({ waitUntil: () => undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PAGE = "https://api.hel.fi/a";
const LIMITS = { ms: 20_000, bytes: 1000 };
const gone = () => Promise.reject(new Error("The handler is gone"));
/** As Cloudflare gives it to the object */
function given(send: Relay) {
  const letGo = vi.fn();
  return { letGo, relay: Object.assign(send, { dup: () => Object.assign((...r: Parameters<Relay>) => send(...r), { [Symbol.dispose]: letGo }) }) as Relay };
}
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
    const service = { id: "helsinki", name: "Helsinki", most: 9 };
    const question = () => gate.keep(service, "page", () => gate.ask(service, PAGE, LIMITS), () => HOUR);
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
    const broken = () => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode("ha")), c.error(new Error("gone"))) }));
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
    const { relay, letGo } = given(async () => new Response("late"));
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
    expect(letGo).not.toHaveBeenCalled();
    go();
    expect(await answer.text()).toBe("late");
    expect(letGo).toHaveBeenCalledOnce();

    const other = given(async () => undefined);
    await through(other.relay, async () => new Response(null, { status: 202 }));
    await expect(through(other.relay, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(other.letGo).toHaveBeenCalledTimes(2);
  });
});
