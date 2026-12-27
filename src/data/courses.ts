/**
 * Hobbies: Helsinki's courses, which are entries of their own kind in its event service. One is a
 * whole season, or now and then a single day. Espoo's are among its events, each session with its own time.
 */
import { cut } from "../text.ts";
import { addDays, type Day } from "../when.ts";
import { allPages, SERVICES } from "./cities.ts";
import { type Ages, agesOf, isOff, lastDayIn, namesPrice, offersOf, original, placeOf, timesOf, wordsOf } from "./events.ts";
import { AWAY, type Gate, HOUR } from "./gate.ts";

export interface Course {
  id: string;
  name: string;
  short: string;
  place: string;
  city: string;
  areas: string[];
  /** Of the whole season. The same day twice for a single day; no last one when the data gives no end */
  first: Day;
  last?: Day;
  /** When all of it is over, if the data has the time */
  over?: number;
  /** Of its first session */
  time?: string;
  ages?: Ages;
  free: boolean;
  named?: true;
  prices: string[];
  paid: boolean;
  /** When sign-up begins and ends, if the data says it */
  opens?: Day;
  closes?: Day;
}
export interface Courses {
  at: number;
  courses: Course[];
  missing: string[];
  broken: boolean;
}

/** Courses that begin within so many days are there too */
const AHEAD = 60;
/** Hours. They change seldom, and are many */
export const COURSES_KEPT = 12;
/** 767 in December 2026. A page took two to four seconds */
const MOST_PAGES = 8;

type Raw = Record<string, unknown>;
/** Many of the city's own courses have their ages only in the name, "5–6-vuotiaat" or "(7–10-v.)" */
function agesIn(name: string): Ages | undefined {
  const [, least, most] = /(?<![\d.])(\d{1,2})\s?[–-]\s?(\d{1,2})\s?-?\s?v(?:uotia|\.)/i.exec(name)?.map(Number) ?? [];
  return least !== undefined && most !== undefined && least < most ? { least, most } : undefined;
}
/** Undefined when it's for adults, "odd" when it isn't a course as we know them */
function readCourse(value: unknown): Course | "off" | "odd" | undefined {
  const raw = (value ?? {}) as Raw;
  const [id, name, times] = [raw["id"], original(wordsOf(raw["name"])), timesOf(raw)];
  if (isOff(raw)) return "off";
  if (typeof id !== "string" || !name || !times || raw["type_id"] !== "Course") return "odd";
  const ages = agesOf(raw) ?? agesIn(name);
  if ((ages?.least ?? 0) >= 18) return undefined;
  const [offers, place, short] = [offersOf(raw), placeOf(raw), wordsOf(raw["short_description"])];
  const free = offers.length > 0 && offers.every((o) => o.free);
  const [opens, closes] = [timesOf({ start_time: raw["enrolment_start_time"] })?.day, lastDayIn(raw["enrolment_end_time"])];
  return {
    id,
    name: cut(name, 150),
    short: cut(original(short) ?? "", 120),
    place: cut(place.name, 80),
    city: place.city,
    areas: place.areas,
    first: times.day,
    ...(times.lastDay && { last: times.lastDay }),
    ...(times.over !== undefined && { over: times.over }),
    ...(times.time && { time: times.time }),
    ...(ages && { ages }),
    free,
    ...(free && namesPrice(short, wordsOf(raw["description"]), ...offers.flatMap((o) => [o.what, o.price ?? {}])) && { named: true as const }),
    prices: free ? [] : offers.flatMap((o) => (o.price ? [cut(original(o.price)!, 80)] : [])).slice(0, 3),
    paid: offers.some((o) => !o.free),
    ...(opens && { opens }),
    ...(closes && { closes }),
  };
}
/** One that breaks the reading is one that can't be read, not the end of all */
function courseOf(value: unknown): Course | "off" | "odd" | undefined {
  try {
    return readCourse(value);
  } catch {
    return "odd";
  }
}

/** Those that are running on a day or begin in the weeks after it. Only the days are asked for */
export const coursesFrom = (gate: Gate, from: Day): Promise<Courses> =>
  gate.keep(
    SERVICES.helsinki,
    `courses helsinki ${from}`,
    async () => {
      const at = gate.now();
      const days = { from, to: addDays(from, AHEAD) };
      const { rows, cut: missing, failed } = await allPages(gate, SERVICES.helsinki, { event_type: "Course", keyword: "yso:p4354", super_event: "none", include: "location", sort: "-start_time" }, days, courseOf, MOST_PAGES);
      const courses = new Map<string, Course>();
      const odd = rows.filter((r) => r === "odd").length;
      for (const course of rows) if (typeof course === "object") courses.set(course.id, course);
      // It ignores what it doesn't know, and would give its events then
      if (rows.length && odd === rows.length) throw gate.failed(SERVICES.helsinki, "answered with something this server doesn't understand");
      const said = missing?.replace(/events/, "courses");
      return { at, courses: [...courses.values()], missing: [...(said ? [`${said} The ones that began longest ago are missing.`] : []), ...(odd ? [`${odd} of Helsinki's courses couldn't be read.`] : [])], broken: failed === true };
    },
    ({ broken }) => (broken ? AWAY : COURSES_KEPT * HOUR),
  );
