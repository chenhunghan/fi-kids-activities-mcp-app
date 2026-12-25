/** One request for public data. An answer that leads elsewhere isn't followed. */
import packageJson from "../../package.json" with { type: "json" };

/** Says which program asks, and nothing about who runs it: never a browser */
export const USER_AGENT = `${packageJson.name}/${packageJson.version}`;

export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export interface Limits {
  /** The whole answer has to be there in this time */
  ms: number;
  /** Unpacked */
  bytes: number;
}
export type Send = (url: string, limits: Limits) => Promise<Answer>;

/** Nothing came back that could be read to its end */
export class NoAnswer extends Error {}

export const send: Send = async (url, { ms, bytes }) => {
  // Not AbortSignal.timeout(): on Cloudflare that keeps the object awake for all this time, also after the answer
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), ms);
  try {
    const res = await fetch(url, { headers: { Accept: "*/*", "User-Agent": USER_AGENT }, redirect: "manual", signal: late.signal });
    const decoder = new TextDecoder();
    let body = "";
    let size = 0;
    for await (const chunk of res.body ?? []) {
      if ((size += chunk.length) > bytes) throw new NoAnswer();
      body += decoder.decode(chunk, { stream: true });
    }
    return { status: res.status, headers: Object.fromEntries(res.headers), body: body + decoder.decode() };
  } catch {
    throw new NoAnswer();
  } finally {
    clearTimeout(timer);
    late.abort();
  }
};

const MINUTE = 60_000;
/** How long a host is left alone after a no, unless it asks for longer */
const PAUSE = { 403: 60 * MINUTE, 429: 15 * MINUTE } as Record<number, number>;
const LONGEST = 24 * 60 * MINUTE;

/** Milliseconds to leave the host alone, or undefined when the answer isn't a no */
export function pauseOf({ status, headers }: Answer, now: number): number | undefined {
  const least = PAUSE[status];
  if (least === undefined) return undefined;
  const after = headers["retry-after"] ?? "";
  const asked = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - now || 0;
  return Math.min(Math.max(asked, least), LONGEST);
}
