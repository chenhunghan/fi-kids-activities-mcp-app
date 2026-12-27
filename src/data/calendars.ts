/** Theatres whose sites run The Events Calendar, a program with an open interface: every performance with its time. */
import type { CityName } from "../areas.ts";
import { plain } from "../text.ts";
import { type Day, isDay } from "../when.ts";
import { type Event, timesOf } from "./events.ts";
import { AWAY, type Gate, HOUR, named } from "./gate.ts";
import { CHANGED, detailsFrom, eventOf, LIMITS, type Source, unread } from "./page.ts";
import type { Found, Reader } from "./reader.ts";
import { Tell } from "../tell.ts";

interface Theatre extends Source {
  site: string;
}
export const THEATRES: Theatre[] = [
  { id: "sampo", name: "Nukketeatteri Sampo", credit: "Sampo", most: 24, cities: ["Helsinki"], marked: "a puppet theatre for children", site: "https://nukketeatterisampo.fi" },
  { id: "raatikko", name: "Tanssiteatteri Raatikko", credit: "Raatikko", most: 24, cities: ["Vantaa"], marked: "a dance theatre for children and young people", site: "https://www.raatikko.fi" },
];
const PATH = "/wp-json/tribe/events/v1/events";
const PAGE = 50;
const MOST_PAGES = 2;

type Raw = Record<string, unknown>;
const jsonOf = (body: string): Raw | undefined => {
  try {
    return JSON.parse(body) as Raw;
  } catch {
    return undefined;
  }
};
const text = (value: unknown): string => (typeof value === "string" ? plain(value) : "");
/** "2027-02-13 15:00:00", in UTC */
const utc = (value: unknown): string | undefined => (typeof value === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? `${value.replace(" ", "T")}Z` : undefined);

/** Left out are those for adults and those on tour elsewhere. Undefined when it can't be read */
function read(it: Theatre, raw: Raw): Event | "left out" | undefined {
  // The name has the date and time once more: "… 13.2.2027 klo 17"
  const name = text(raw?.["title"]).replace(/\s*\d\d?\.\d\d?\.(?:\d{4})?\s+klo\s+[\d.:]+$/, "");
  const link = typeof raw?.["url"] === "string" ? URL.parse(raw["url"]) : null;
  const allDay = raw?.["all_day"] === true;
  const [start, end] = allDay ? [raw["start_date"], raw["end_date"]].map((d) => (typeof d === "string" ? d.slice(0, 10) : undefined)) : [utc(raw?.["utc_start_date"]), utc(raw?.["utc_end_date"])];
  const times = start && !Number.isNaN(Date.parse(start)) && (!allDay || isDay(start)) ? timesOf({ start_time: start, end_time: end }) : undefined;
  if (!name || !times || typeof raw["id"] !== "number" || link?.origin !== it.site) return undefined;
  if (/^aikuis/i.test(name)) return "left out";
  const venue = (raw["venue"] ?? {}) as Raw;
  const said = text(venue["city"]);
  // On tour it can be anywhere
  const city = (["Helsinki", "Espoo", "Vantaa"] as CityName[]).find((c) => c === said) ?? (said ? undefined : it.cities[0]);
  if (!city) return "left out";
  const cost = text(raw["cost"]);
  const free = /^(?:ilmainen|maksuton|vapaa pääsy|0+(?:[.,]0+)?\s*€)$/i.test(cost);
  // Many have their start as their end too
  const ends = times.until !== times.time || times.lastDay !== times.day;
  return eventOf({ id: `${it.id}:${raw["id"]}`, name: { fi: name }, short: { fi: text(raw["description"]) }, place: text(venue["venue"]) || it.name, city, link: link.href, day: times.day, time: times.time, ...(ends && { until: times.until, lastDay: times.lastDay }), prices: cost && !free ? [cost] : [], free, series: true });
}

export function calendarReader(gate: Gate, it: Theatre): Reader {
  const load = async (from: Day, to: Day): Promise<Found> => {
    const at = gate.now();
    const rows: Raw[] = [];
    const missing: string[] = [];
    let broken = false;
    for (let page = 1; page <= MOST_PAGES; page++) {
      try {
        const { status, body } = await gate.ask(it, `${it.site}${PATH}?per_page=${PAGE}&start_date=${from}&end_date=${to}${page > 1 ? `&page=${page}` : ""}`, LIMITS, { orNone: true });
        const answer = jsonOf(body);
        // For days without any it can say so with a 404, in its own words
        if (status === 404 && typeof answer?.["code"] === "string" && !String(answer["code"]).startsWith("rest_")) break;
        const [part, total] = [answer?.["events"], answer?.["total"]];
        if (status !== 200 || !Array.isArray(part) || typeof total !== "number" || (total > 0 && !part.length)) throw gate.failed(it, CHANGED);
        rows.push(...(part as Raw[]));
        if (rows.length >= total) break;
        if (page === MOST_PAGES) missing.push(`${it.name} has ${total} performances on these days, and the first ${rows.length} were read. Ask for fewer days.`);
      } catch (err) {
        if (page === 1 || !(err instanceof Tell)) throw err;
        broken = true;
        missing.push(`Only the first ${rows.length} performances were read: ${err.message}`);
        break;
      }
    }
    const events = rows.map((raw) => read(it, raw));
    const odd = events.filter((e) => e === undefined).length;
    if (rows.length && odd === rows.length) throw gate.failed(it, CHANGED);
    return { at, events: events.filter((e) => typeof e === "object"), missing: [...missing, ...unread(it, odd)], broken };
  };
  return {
    prefixes: [it.id],
    cities: it.cities,
    districts: false,
    credit: `${it.credit}'s own site`,
    own: it.credit,
    hours: 6,
    find: ({ from, to }) => gate.keep(it, `events ${it.id} ${from} ${to}`, () => load(from, to), ({ broken }) => (broken ? AWAY : 6 * HOUR)),
    async one(id) {
      const number = /^\w+:(\d+)$/.exec(id)?.[1];
      if (!number) return undefined;
      const { at, event } = await gate.keep<{ at: number; event?: Event }>(
        it,
        named("event", id),
        async () => {
          const at = gate.now();
          const { status, body } = await gate.ask(it, `${it.site}${PATH}/${number}`, LIMITS, { orNone: true, one: true });
          if (status === 404) return { at };
          const event = read(it, jsonOf(body) ?? {});
          if (typeof event !== "object") throw gate.failed(it, CHANGED, { one: true });
          return { at, event };
        },
        () => HOUR,
      );
      return event && { at, details: detailsFrom(event, it.marked) };
    },
  };
}
