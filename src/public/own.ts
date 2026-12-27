/**
 * All that's only this project's in its public server, beside public.json. The
 * other files in this folder name no source, tool or town, and are the same in
 * every project that has them.
 */
import { Answers } from "../answers.ts";
import type { Gate } from "../data/gate.ts";
import { SERVICES, sourcesOver } from "../data/readers.ts";
import { createServer } from "../server.ts";
import type { Source } from "./sharing.ts";

/**
 * Requests at most, in a minute from one address, and in an hour from all of them.
 * public.json says them too. One at a time is worked on, so the minute's number says
 * how long one address can hold up everybody: the dearest question, a month in all
 * towns, takes 25 ms once its events are kept. That's two or three seconds. Reading
 * them takes up to 0.4 s, and the sources' own limits say how often that can be
 * (measured on a computer in December 2026, not on Cloudflare).
 */
export const MOST = { inMinute: 100, fromAll: 1_500 };

/** By their ids in the storage */
export const SOURCES: Source[] = SERVICES;

/** Makes a server for each request, with the same tools as a person's own */
export function serverOver(gate: Gate): () => ReturnType<typeof createServer> {
  const answers = new Answers(sourcesOver(gate));
  return () => createServer(answers);
}
