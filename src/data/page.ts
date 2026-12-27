/**
 * For sources that are one page or list of a place's own site: what they have in
 * common. Each has a file that says where the page is and how it's read.
 */
import { createHash } from "node:crypto";
import type { CityName } from "../areas.ts";
import { cut, plain } from "../text.ts";
import { addDays, type Day, type Days, isDay, momentAt } from "../when.ts";
import { type Details, type Event, isAbout, original, sayTimes, saysOff, type Words } from "./events.ts";
import { type Gate, HOUR, type Service } from "./gate.ts";
import type { Found, Reader } from "./reader.ts";

/** Long enough to know what it is. The rest is on its page */
const SHORT = 300;
export const LIMITS = { ms: 10_000, bytes: 3_000_000 };
/** What's said of a page that's made in another way now */
export const CHANGED = "answered with something this server doesn't understand";

/** What a page says about one event */
export interface Entry {
  id: string;
  name: Words;
  short?: Words;
  place: string;
  city: CityName;
  link: string;
  day: Day;
  lastDay?: Day | undefined;
  time?: string | undefined;
  until?: string | undefined;
  ages?: Event["ages"];
  prices?: string[];
  free?: boolean;
  regular?: boolean;
  series?: boolean;
  why?: Event["why"];
}
/** The moment something is over. "24:00" and what's before its start are the next day's */
export function overOf(last: Day, until: string, time?: string): number | undefined {
  if (until === "24:00") return momentAt(addDays(last, 1), "00:00");
  return momentAt(time !== undefined && until < time ? addDays(last, 1) : last, until);
}
export function eventOf({ time, until, short, lastDay = undefined, ages, regular, ...e }: Entry): Event {
  const last = lastDay ?? (time && !until ? undefined : e.day);
  const over = until && last ? overOf(last, until, last === e.day ? time : undefined) : undefined;
  return {
    placeId: "",
    areas: [e.city.toLowerCase()],
    series: false,
    free: false,
    prices: [],
    paid: (e.prices ?? []).length > 0,
    why: "keyword",
    ...e,
    short: Object.fromEntries(Object.entries(short ?? {}).filter(([, text]) => text).map(([l, text]) => [l, cut(text, SHORT)])),
    ...(time && { time }),
    ...(until && { until }),
    ...(last && { lastDay: last }),
    ...(over !== undefined && { over }),
    ...(ages && { ages }),
    ...(regular && { regular: true as const }),
    ...(saysOff(e.name) && { out: "off" as const }),
  };
}
export const detailsFrom = (event: Event, marked: string | undefined): Details => {
  const { name, short, place, city, link, ages, prices, free, paid, series, out } = event;
  const about = original(short);
  return { name, off: out === "off", when: [sayTimes(event)], series, where: `${place}, ${city}`, prices: prices.map((price) => ({ price })), free, paid, ...(ages && { ages }), ...(marked && { marked }), ...(about && { about }), ...(link && { link }) };
};

export interface Source extends Service {
  /** As it's named among the places' own pages */
  credit: string;
  cities: CityName[];
  /** Why its events are for children: what the source is, or undefined when only their words tell */
  marked?: string;
}
/** A reader of one page that has everything it has, whatever days are asked for. `rows` is how many there were to read. */
export function pageReader(gate: Gate, it: Source, url: string, read: (body: string, now: number) => { events: Event[]; odd: number; rows: number; missing?: string[] }, more?: (event: Event, details: Details) => Promise<Details>): Reader {
  const all = (): Promise<Found> =>
    gate.keep(
      it,
      `events ${it.id}`,
      async () => {
        const at = gate.now();
        const { body } = await gate.ask(it, url, LIMITS);
        const { events, odd, rows, missing = [] } = read(body, at);
        // Each of them always has some: without any that can be read, the page is made in another way now
        if (rows - odd <= 0) throw gate.failed(it, CHANGED);
        return { at, events: [...new Map(events.map((e) => [`${e.id} ${e.day} ${e.time}`, e])).values()], missing: [...unread(it, odd), ...missing], broken: false };
      },
      () => 6 * HOUR,
    );
  return {
    prefixes: [it.id],
    cities: it.cities,
    districts: false,
    credit: `${it.credit}'s own site`,
    own: it.credit,
    hours: 6,
    find: all,
    async one(id) {
      const { at, events } = await all();
      const same = events.filter((e) => e.id === id);
      // Several dates can have one page, and only some of them be cancelled
      const event = same.find((e) => e.out !== "off") ?? same[0];
      if (!event) return undefined;
      const details = { ...detailsFrom(event, event.why === "keyword" ? it.marked : undefined), when: same.map((e) => `${sayTimes(e)}${e.out === "off" && event.out !== "off" ? " (cancelled)" : ""}`) };
      return { at, details: more ? await more(event, details) : details };
    },
  };
}
export const unread = (it: Service, odd: number): string[] => (odd ? [`${odd} of ${it.name}'s events couldn't be read.`] : []);

/** The first of a tag's contents, as text. `having` is what else its opening tag must have */
export const textIn = (html: string, tag: string, having = ""): string => plain(new RegExp(`<${tag}\\b[^>]*${having}[^>]*>([\\s\\S]*?)</${tag}>`).exec(html)?.[1] ?? "");
/** Whole parts of a page, each from where `start` is found to the next one */
export const partsAt = (html: string, start: RegExp): string[] => {
  const at = [...html.matchAll(new RegExp(start, "g"))].map((m) => m.index);
  return at.map((from, i) => html.slice(from, at[i + 1]));
};
/** Its first link to its own site */
export function linkIn(html: string, site: string): string | undefined {
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const url = URL.parse(href!.replaceAll("&amp;", "&"), site);
    if (url?.origin === site && !/[\s"<>]/.test(url.href)) return url.href;
  }
  return undefined;
}
/** An id of a source that has none: always the same for the same address */
export const idOf = (it: Service, link: string): string => `${it.id}:${createHash("sha256").update(link).digest("hex").slice(0, 10)}`;

const dayOf = (d: string, m: string, y: number | string): Day => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
/** "16.1.2027", "24.2.–20.3.2027", "23.–24.1.2027", "26.11.2026 – 20.3.2027": what the first day lacks is the last one's. Undefined when there's another date beside it, which would be lost */
export function spanIn(text: string): { day: Day; lastDay: Day } | undefined {
  const two = /(?<!\d)(\d\d?)\.(?:(\d\d?)\.)?\s?(\d{4})?\s*[-–—]\s*(\d\d?)\.(\d\d?)\.(\d{4})(?!\d)/.exec(text);
  const one = two ? undefined : /(?<!\d)(\d\d?)\.(\d\d?)\.(\d{4})(?!\d)/.exec(text);
  if (/(?<![\d.])\d\d?\.\d\d?\.(?!\d\d(?!\d))/.test(text.replace((two ?? one)?.[0] ?? "", " "))) return undefined;
  if (one) {
    const day = dayOf(one[1]!, one[2]!, one[3]!);
    return isDay(day) ? { day, lastDay: day } : undefined;
  }
  if (!two) return undefined;
  const [, d, m = two[5]!, y, d2, m2, y2] = two;
  const lastDay = dayOf(d2!, m2!, y2!);
  let day = dayOf(d!, m, y ?? y2!);
  // Over the new year
  if (!y && day > lastDay) day = dayOf(d!, m, Number(y2) - 1);
  return isDay(day) && isDay(lastDay) && day <= lastDay ? { day, lastDay } : undefined;
}
/** "14.00–16.00", "9.30", "klo 12:30". Only what's after a dash is an end: "13.00 ja 15.00" are two starts */
export function allHoursIn(text: string): { time: string; until?: string }[] {
  const said = (h: string, m: string): string | undefined => (Number(h) < 24 ? `${h.padStart(2, "0")}:${m}` : undefined);
  return [...text.matchAll(/(?<![\d.])(\d\d?)[.:]([0-5]\d)(?![\d.])(?:\s*[-–—]\s*(?:klo\s*)?(\d\d?)[.:]([0-5]\d)(?![\d.]))?/g)].flatMap(([, h, m, h2, m2]) => {
    const [time, until] = [said(h!, m!), h2 && said(h2, m2!)];
    return time ? [{ time, ...(until && { until }) }] : [];
  });
}
export const hoursIn = (text: string): { time?: string; until?: string } => allHoursIn(text)[0] ?? {};

/** At a museum for everyone: a workshop or a holiday's programme counts too, and it's marked as found by its words */
export const isForFamilies = (...texts: string[]): boolean => texts.some((t) => isAbout({ fi: t }) || /työpaja|askart|(?:joulu|hiihto|talvi|syys)loma/iu.test(t));

/** Those of a list that has only some days */
export const within = (events: Event[], { from, to }: Days): Event[] => events.filter((e) => e.day <= to && (e.lastDay ?? e.day) >= from);
