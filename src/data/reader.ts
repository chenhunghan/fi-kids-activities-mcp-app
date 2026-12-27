/**
 * What every source of events is to the rest of the program. A new one is a file
 * beside this with a function that makes a Reader, one line in readers.ts, and
 * its imitation in test/emulator/hosts.ts.
 */
import type { CityName } from "../areas.ts";
import type { Days } from "../when.ts";
import type { Details, Event } from "./events.ts";

export interface Found {
  /** When it was read */
  at: number;
  /** For children, and maybe also of other days than those asked for */
  events: Event[];
  /** What's missing in it, each a sentence for the person */
  missing: string[];
  /** Something failed on the way, so this isn't kept for long */
  broken: boolean;
}

export interface Reader {
  /** What its events' ids start with, before the colon */
  prefixes: string[];
  /** The cities it can have events in. It isn't asked for another one */
  cities: CityName[];
  /** Whether it says in which of Helsinki's districts something is. If not, it isn't asked for one */
  districts: boolean;
  /** As it's named at the end of an answer, with its licence if it has one */
  credit: string;
  /** Its short name, when it's a place's own page */
  own?: string;
  /** What it gives is never older than so many hours */
  hours: number;
  /**
   * Its events on these days. Throws a Tell, with its name in it, when there's no
   * answer or one that isn't understood: that's never "nothing on".
   */
  find(days: Days): Promise<Found>;
  /** Copies of its events that another source has, for when it failed, with a sentence on what they lack */
  instead?(days: Days): Promise<{ from: Reader; found: Found; says: string }>;
  /** Everything about one. Undefined when it's gone */
  one(id: string): Promise<{ at: number; details: Details } | undefined>;
}
