/**
 * Heureka's programme for each day: shows, laboratory, feeding the rats. The page
 * has it as JavaScript data, which is read by pattern and never run. All of a day
 * is one event here, with the times of each show in its text.
 */
import { plain } from "../text.ts";
import { addDays, type Day, isDay, sayDay, weekday, withYear } from "../when.ts";
import type { Event } from "./events.ts";
import { type Gate, HOUR } from "./gate.ts";
import { CHANGED, detailsFrom, eventOf, hoursIn, LIMITS, type Source } from "./page.ts";
import type { Found, Reader } from "./reader.ts";

export const HEUREKA: Source = { id: "heurekaday", name: "Heureka's day programme", credit: "Heureka", most: 12, alike: true, cities: ["Vantaa"], marked: "the daily programme of a science centre for families" };
const PAGE = "https://www.heureka.fi/pages/tapahtumakalenteri";
/** The part of it with the data: a fourteenth of the page. Its name changes when the site gets a new look */
const PART = `${PAGE}?section_id=template--25582211072381__event_calendar_2025_YGhQLi`;
const WEEKDAYS = ["maanantai", "tiistai", "keskiviikko", "torstai", "perjantai", "lauantai", "sunnuntai"];

/** Its times for each weekday, Monday first */
type Times = string[][];
interface Show {
  name: string;
  from: Day;
  to: Day;
  times: Times;
}
interface Exception {
  shows: string[];
  from: Day;
  to: Day;
  times: Times;
}
interface Programme {
  at: number;
  shows: Show[];
  exceptions: Exception[];
  closed: Day[];
  odd: number;
}

const texts = (list: string): string[] =>
  [...list.matchAll(/"(?:[^"\\]|\\.)*"/g)].flatMap(([text]) => {
    try {
      return [plain(JSON.parse(text) as string)];
    } catch {
      return [];
    }
  });
/** The names without quotes are the page's own. An exception also holds a copy of its shows, whose names are in quotes */
const field = (row: string, name: string): string => new RegExp(`(?<!["\\w])${name}:\\s*(\\[[^\\]]*\\]|"(?:[^"\\\\]|\\\\.)*")`).exec(row)?.[1] ?? "";
const rowsOf = (list: string): string[] => list.split(/(?<!["\w])(?=nimi:\s*")/).slice(1);
function timesOf(row: string): Times | undefined {
  const all = WEEKDAYS.map((d) => field(row, d));
  return all.every((t) => t.startsWith("[")) ? all.map((t) => texts(t).flatMap((time) => hoursIn(time).time ?? [])) : undefined;
}
/** An empty one is no limit, as on the page */
const dayIn = (row: string, name: string, none: Day): Day | undefined => {
  const [day = ""] = texts(field(row, name));
  return day === "" ? none : isDay(day) ? day : undefined;
};

function programmeIn(body: string, at: number): Programme | undefined {
  const from = (name: string): number => body.search(new RegExp(`window\\.${name}\\s*=\\s*\\[`));
  const [shows, exceptions, closed] = [from("eventCalendarData"), from("eventExceptionsData"), from("disabledHolidays")];
  if (shows < 0 || exceptions < shows || closed < exceptions) return undefined;
  const all: Programme = { at, shows: [], exceptions: [], closed: texts(body.slice(closed, body.indexOf("]", closed))).filter(isDay), odd: 0 };
  for (const row of rowsOf(body.slice(shows, exceptions))) {
    const [name, first, last, times] = [texts(field(row, "nimi"))[0], dayIn(row, "alkamispaiva", "0000-01-01"), dayIn(row, "paattymispaiva", "9999-12-31"), timesOf(row)];
    if (name && first && last && times) all.shows.push({ name, from: first, to: last, times });
    else all.odd++;
  }
  for (const row of rowsOf(body.slice(exceptions, closed))) {
    const [names, first, last, times] = [texts(field(row, "appliesToEvents")), dayIn(row, "alkaa", "0000-01-01"), dayIn(row, "paattyy", "9999-12-31"), timesOf(row)];
    if (names.length && first && last && times) all.exceptions.push({ shows: names, from: first, to: last, times });
    else all.odd++;
  }
  return all.shows.length ? all : undefined;
}

/** By the page's own rule: of the exceptions for a show on a day the one that starts last holds, also outside the show's own days */
function timesOn({ shows, exceptions, closed }: Programme, day: Day): { name: string; times: string[] }[] {
  if (closed.includes(day)) return [];
  return shows
    .flatMap((show) => {
      const [now] = exceptions.filter((e) => e.shows.includes(show.name) && e.from <= day && e.to >= day).toSorted((a, b) => b.from.localeCompare(a.from));
      if (!now && (show.from > day || show.to < day)) return [];
      const times = (now ?? show).times[weekday(day)]!.toSorted();
      return times.length ? [{ name: show.name, times: [...new Set(times)] }] : [];
    })
    .toSorted((a, b) => a.times[0]!.localeCompare(b.times[0]!));
}
const said = (programme: Programme, day: Day): string => timesOn(programme, day).map(({ name, times }) => `${name} ${times.join(", ")}`).join("; ");

export function heurekaReader(gate: Gate): Reader {
  const all = (): Promise<Programme> =>
    gate.keep(
      HEUREKA,
      "events heurekaday",
      async () => {
        const at = gate.now();
        const part = await gate.ask(HEUREKA, PART, LIMITS, { orNone: true });
        const found = programmeIn(part.body, at) ?? programmeIn((await gate.ask(HEUREKA, PAGE, LIMITS)).body, at);
        if (!found) throw gate.failed(HEUREKA, CHANGED);
        return found;
      },
      () => 6 * HOUR,
    );
  const on = (programme: Programme, day: Day): Event | undefined => {
    const [first] = timesOn(programme, day);
    return first && eventOf({ id: `${HEUREKA.id}:${day.replaceAll("-", "")}`, name: { fi: "Heurekan päivän ohjelma" }, short: { fi: `${sayDay(day)}: ${said(programme, day)}` }, place: "Tiedekeskus Heureka", city: "Vantaa", link: PAGE, day, time: first.times[0], series: true });
  };
  return {
    prefixes: [HEUREKA.id],
    cities: HEUREKA.cities,
    districts: false,
    credit: `${HEUREKA.credit}'s own site`,
    own: HEUREKA.credit,
    hours: 6,
    async find({ from, to }): Promise<Found> {
      const programme = await all();
      const events: Event[] = [];
      for (let day = from; day <= to; day = addDays(day, 1)) events.push(...[on(programme, day)].filter((e) => e !== undefined));
      return { at: programme.at, events, missing: programme.odd ? [`${programme.odd} of Heureka's shows or changes couldn't be read, so its times may be wrong.`] : [], broken: false };
    },
    async one(id) {
      const day = id.replace(/^\w+:(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
      const programme = await all();
      const event = isDay(day) ? on(programme, day) : undefined;
      if (!event) return undefined;
      return { at: programme.at, details: { ...detailsFrom(event, HEUREKA.marked), about: said(programme, day), when: [`${withYear(day)}, each show at its own times: see below`], series: true } };
    },
  };
}
