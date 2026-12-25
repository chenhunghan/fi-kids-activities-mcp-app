/** All sources of events. Of an event that two of them have, the one that's first here is shown. */
import { calendarReader, THEATRES } from "./calendars.ts";
import { City } from "./cities.ts";
import { type Courses, coursesFrom } from "./courses.ts";
import type { Gate } from "./gate.ts";
import { heurekaReader } from "./heureka.ts";
import { ilmailuReader, merkkiReader, teatterimuseoReader } from "./museums.ts";
import { museotReader } from "./museot.ts";
import { parishReader } from "./parish.ts";
import type { Reader } from "./reader.ts";
import type { Day } from "../when.ts";
import { Nearby } from "./nearby.ts";
import { cirkoReader, hurjaruuthReader, kapsakkiReader, netticketReader, svenskaReader } from "./stages.ts";
import { venueReader, Venues, WITH_DATES } from "./venues.ts";

export interface Sources {
  readers: Reader[];
  venues: Venues;
  courses(from: Day): Promise<Courses>;
  nearby: Nearby;
}

export function sourcesOver(gate: Gate): Sources {
  const venues = new Venues(gate);
  const own = [heurekaReader, merkkiReader, ilmailuReader, teatterimuseoReader, kapsakkiReader, cirkoReader, hurjaruuthReader, svenskaReader, netticketReader, parishReader].map((reader) => reader(gate));
  return {
    venues,
    courses: (from) => coursesFrom(gate, from),
    nearby: new Nearby(gate),
    // Museot.fi is last: it has only the days of what a museum's own page has with times
    readers: [new City(gate, "helsinki"), new City(gate, "espoo"), ...WITH_DATES.map((name) => venueReader(venues, name)), ...THEATRES.map((it) => calendarReader(gate, it)), ...own, museotReader(gate)],
  };
}

/** Whose event an id is. Helsinki's come from many programs, so whatever no other source knows is asked there. */
export const readerOf = (readers: Reader[], id: string): Reader => readers.find((r) => r.prefixes.includes(id.split(":")[0]!)) ?? readers[0]!;
