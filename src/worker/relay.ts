/**
 * Where requests for the events leave from. Cloudflare runs the Worker's `fetch`
 * handler in Finland (`placement` in wrangler.jsonc), but not the object, which
 * stays where it was made. So the object still decides what's asked and when,
 * and has the handler that called it send each request.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { type RpcStub, waitUntil } from "cloudflare:workers";
import { begin, read, send, type Send } from "../data/send.ts";
import { type Env, mine } from "./env.ts";

/**
 * Nothing when a service gave no answer: an error would lose its class on the
 * way. It throws only when the handler is gone, also when it's asked for nothing.
 * The answer's body is read in the object: on the free plan a handler has 10 ms
 * of computing time, and one question can bring many megabytes.
 */
export type Relay = (url?: string, ms?: number) => Promise<Response | undefined>;

/** In the handler: a call to the object that may ask a service. */
export function visit<T>(env: Env, call: (object: ReturnType<typeof mine>, relay: Relay) => T): T {
  let letGo = (): void => undefined;
  // An assistant that gives up doesn't cut it off: Cloudflare keeps the handler for up to 30 more seconds
  waitUntil(new Promise<void>((resolve) => (letGo = resolve)));
  const relay: Relay = async (url, ms) => {
    if (url === undefined) return undefined;
    const late = new AbortController();
    setTimeout(() => late.abort(), ms);
    return begin(url, late.signal).catch(() => undefined);
  };
  return call(mine(env), Object.assign(relay, { [Symbol.dispose]: letGo }));
}

const current = new AsyncLocalStorage<{ relay: Relay | undefined }>();

/** In the object: what `run` asks of a service goes through `relay`, also when it has to wait for its turn and while its answer is streamed. */
export async function through(relay: Relay, run: () => Promise<Response>): Promise<Response> {
  // Cloudflare takes the function back when the call returns, and a streamed answer has only begun then
  const kept = (relay as RpcStub<Relay>).dup();
  const letGo = () => kept[Symbol.dispose]();
  // An assistant that leaves before the end doesn't give it back: the handler would end, and what's on its way be asked for twice
  try {
    const answer = await current.run({ relay: kept as unknown as Relay }, run);
    if (answer.body) return new Response(answer.body.pipeThrough(new TransformStream({ flush: letGo })), answer);
    letGo();
    return answer;
  } catch (err) {
    letGo();
    throw err;
  }
}

/** So long the handler has to say that it's still there */
const THERE_MS = 2_000;
const isThere = async (relay: Relay): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), THERE_MS);
  });
  try {
    return await Promise.race([relay().then(() => true), silent]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * From the object itself when there's no handler: for the version before an
 * update, and once the handler is gone, long after its assistant. What was with
 * it then is asked for once more, because others may be waiting for the same.
 * That counts as another request.
 */
export const relayed: Send = async (url, limits) => {
  const way = current.getStore();
  if (!way?.relay) return send(url, limits);
  const { relay } = way;
  try {
    return await read(limits, () => relay(url, limits.ms));
  } catch (err) {
    if (await isThere(relay)) throw err;
    way.relay = undefined;
    if (!limits.again()) throw err;
    return send(url, limits);
  }
};
