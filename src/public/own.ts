/**
 * All that's only this project's in its public server, beside public.json. The
 * other files in this folder name no source, tool or town, and are the same in
 * every project that has them.
 */
import { Answers } from "../answers.ts";
import type { Gate, Service } from "../data/gate.ts";
import { SERVICES, sourcesOver } from "../data/readers.ts";
import { createServer } from "../server.ts";

/**
 * Requests at most, in a minute from one address, and in an hour from all of them.
 * public.json says them too. One at a time is worked on, so the minute's number says
 * how long one address can hold up everybody: the dearest question, a month in all
 * towns, takes 25 ms once its events are kept. That's two or three seconds. Reading
 * them takes up to 0.4 s, and the sources' own limits say how often that can be
 * (measured on a computer in December 2026, not on Cloudflare).
 */
export const MOST = { inMinute: 100, fromAll: 1_500 };

/** The services that have a limit, by their ids in the storage. Of one that isn't `alike`, each caller gets a share */
export const SOURCES: Service[] = SERVICES;

/** What the page says about what's kept, beside what's true of every public server */
export const KEPT = {
  en: "What's kept shows which days somebody asked about, which events they opened, and near which districts they looked for places. It never shows a child's age or the words that they searched with.",
  fi: "Säilytetyistä tiedoista näkee, mistä päivistä on kysytty, mitä tapahtumia on avattu ja minkä kaupunginosien läheltä on etsitty paikkoja. Lapsen ikä tai hakusanat eivät näy niistä koskaan.",
};

/** Makes a server for each request, with the same tools as a person's own */
export function serverOver(gate: Gate): () => ReturnType<typeof createServer> {
  const answers = new Answers(sourcesOver(gate));
  return () => createServer(answers);
}
