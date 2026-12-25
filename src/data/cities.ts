/**
 * The events of Helsinki (with Vantaa's) and Espoo: Linked Events, open data that
 * needs no key. A question's days are all that's asked for, never an age, a
 * district or a word. docs/sources.md says what was seen there.
 */
import type { CityName } from "../areas.ts";
import { Tell } from "../tell.ts";
import { addDays, type Day, type Days, sayDay } from "../when.ts";
import { type Details, detailsOf, type Event, KEYWORDS, original, readEvent, timesOf, wordsOf } from "./events.ts";
import { AWAY, type Gate, HOUR, type Service } from "./gate.ts";
import type { Found, Reader } from "./reader.ts";

interface Api extends Service {
  /** Helsinki's events come from many programs, and each has a prefix of its own: they're all that no other reader has */
  prefixes: string[];
  cities: CityName[];
  credit: string;
  url: string;
  /** What's asked for, one after another */
  searches: Record<string, string>[];
  /** Only the copies of Espoo's events that it holds */
  copies?: true;
  wait?: number;
}
const BYTES = 6_000_000;
/** For all pages of one city together */
const WAIT = 40_000;
export const PAGE = 100;
export const MOST_PAGES = 4;

/** Espoo gives nothing at all, and no error, when it doesn't know one of the keywords */
const IN_ESPOO = ["espoo:a1", "yso:p4354"];
export type CityId = "helsinki" | "espoo";
const HELSINKI_WORDS = { full_text_language: "fi", full_text: "lapset or perhe or lapsiperhe or vauva or taapero or koululainen or leikkipuisto" };
const IN_HELSINKI = { keyword: Object.keys(KEYWORDS).filter((k) => k !== "espoo:a1").join(",") };
export const SERVICES: Record<CityId, Api> = {
  helsinki: {
    id: "helsinki",
    prefixes: [],
    cities: ["Helsinki", "Vantaa"],
    credit: "City of Helsinki, CC BY 4.0",
    name: "Helsinki's event service",
    most: 60,
    url: "https://api.hel.fi/linkedevents/v1/event/",
    searches: [
      IN_HELSINKI,
      // Some events for families have no such keyword, the ticketed shows above all
      HELSINKI_WORDS,
    ],
  },
  espoo: { id: "espoo", prefixes: ["espooevents"], cities: ["Espoo"], credit: "City of Espoo, CC BY 4.0", name: "Espoo's event service", most: 60, url: "https://api.espoo.fi/events/v1/event/", searches: [{ keyword: IN_ESPOO.join(",") }] },
};

/** Helsinki's copies of Espoo's events. Asked for only when Espoo itself fails */
const COPIES = { ...SERVICES.helsinki, cities: ["Espoo"], copies: true as const, wait: 15_000 } satisfies Api;

type Raw = Record<string, unknown>;
export interface Rows<T> {
  rows: T[];
  count: number;
  /** Not all of them were read */
  cut?: string;
  /** … because something failed */
  failed?: true;
}

/** All events of a search, page after page, each made small at once: whole ones would fill the memory. When a later page fails, what came before stays, and it says so. */
export async function allPages<T>(gate: Gate, city: Service & { url: string }, what: Record<string, string>, days: Days, end: number, read: (row: unknown) => T, most = MOST_PAGES): Promise<Rows<T>> {
  const query = new URLSearchParams({ format: "json", start: days.from, end: days.to, page_size: String(PAGE), ...what });
  const rows: T[] = [];
  let last: unknown;
  let count = 0;
  /** All that start before this day were read */
  const upTo = (): string => {
    if (what["sort"] !== "start_time") return "";
    const day = last ? timesOf(last as Raw)?.day : undefined;
    return day && day > days.from ? ` Only what starts before ${sayDay(day)} is all here.` : " Ask for fewer days.";
  };
  for (let page = 1; page <= most; page++) {
    if (page > 1) query.set("page", String(page));
    try {
      const left = end - Date.now();
      if (left <= 0) throw new Tell(`${city.name} was too slow.`);
      const { body } = await gate.ask(city, `${city.url}?${query}`, { ms: left, bytes: BYTES });
      const part = partOf(gate, city, body, days);
      rows.push(...part.rows.map(read));
      last = part.rows.at(-1);
      count = part.count;
      if (!part.more) return { rows, count };
    } catch (err) {
      if (page === 1 || !(err instanceof Tell)) throw err;
      return { rows, count, failed: true, cut: `Only ${rows.length} of ${count} events were read: ${err.message}${upTo()}` };
    }
  }
  return { rows, count, cut: `${city.name} has ${count} events for these days, and only ${rows.length} were read.${upTo()}` };
}

function partOf(gate: Gate, city: Service, body: string, days: Days): { rows: unknown[]; count: number; more: boolean } {
  type List = { meta?: { count?: unknown; next?: unknown }; data?: unknown } | null;
  let answer: List | undefined;
  try {
    answer = JSON.parse(body) as List;
  } catch {
    // Said below
  }
  const { count, next } = answer?.meta ?? {};
  const rows = answer?.data;
  if (typeof count !== "number" || !Array.isArray(rows) || (count > 0 && rows.length === 0)) throw gate.failed(city, "answered with something this server doesn't understand");
  // It doesn't say so when it ignores what was asked
  if (rows.some((row) => isFarFrom(row, days))) throw gate.failed(city, "answered about other days than were asked for");
  return { rows, count, more: typeof next === "string" };
}

/** What's needed of an entry */
interface Read {
  id?: string;
  event?: Event;
  /** It couldn't be read */
  odd?: true;
  /** Whether a search by words should find it */
  says: boolean;
}
function readRow(city: Api, value: unknown): Read {
  const row = value as Raw | null;
  const id = row?.["id"];
  if (!row || typeof id !== "string") return { says: false };
  const says = /\b(lapset|perhe|vauva)\b/i.test(JSON.stringify([wordsOf(row["name"]).fi, wordsOf(row["short_description"]).fi]));
  // A copy of what Espoo has itself, with less in it
  if ((row["data_source"] === "espoo_le") !== (city.copies === true) || row["deleted"] === true || row["super_event_type"] === "recurring") return { id, says };
  try {
    const event = readEvent(row);
    return { id, says, ...(event && { event }) };
  } catch {
    return { id, says, odd: true };
  }
}

export class City implements Reader {
  readonly prefixes: string[];
  readonly cities: CityName[];
  readonly districts: boolean;
  readonly credit: string;
  readonly instead?: NonNullable<Reader["instead"]>;
  private gate: Gate;
  private city: Api;

  constructor(gate: Gate, id: CityId) {
    this.gate = gate;
    this.city = SERVICES[id];
    const { prefixes, cities, credit } = this.city;
    [this.prefixes, this.cities, this.credit, this.districts] = [prefixes, cities, credit, id === "helsinki"];
    if (id === "espoo") this.instead = async (days) => ({ from: new City(gate, "helsinki"), found: await this.load(COPIES, days), says: "Helsinki's copies of Espoo's events are here instead: they have no ages, and some may be missing." });
  }

  /** All events for children on these days. Throws a Tell when the city gives nothing. */
  find = (days: Days): Promise<Found> => this.load(this.city, days);
  private load = (city: Api, days: Days): Promise<Found> => this.gate.keep(city, `${city.copies ? "copies" : "events"} ${city.id} ${days.from} ${days.to}`, () => this.read(city, days), ({ broken }) => (broken ? AWAY : HOUR));

  private async read(city: Api, days: Days): Promise<Found> {
    const end = Date.now() + (city.wait ?? WAIT);
    const at = this.gate.now();
    const missing: string[] = [];
    let broken = false;
    const rows = new Map<string, Read>();
    let odd = 0;
    const search = async (what: Record<string, string>): Promise<Rows<Read>> => {
      const found = await this.pages(city, days, what, end);
      if (found.cut) missing.push(found.cut);
      if (found.failed) broken = true;
      for (const row of found.rows) {
        if (row.id === undefined) odd++;
        else if (!rows.has(row.id)) rows.set(row.id, row);
      }
      return found;
    };

    const [first, ...others] = city.searches;
    const found = await search(first!);
    // "None" can also mean that it doesn't know the keywords any more. Its other events tell
    if (found.count === 0 && (await search({})).count === 0) {
      broken = true;
      missing.push(`${city.name} gave no events at all for these days, not even for adults, so its list may be broken.`);
    }
    for (const what of others) {
      try {
        const more = await search(what);
        const should = found.rows.some((row) => row.says);
        if (more.count === 0 && should) {
          broken = true;
          missing.push(`${city.name} didn't search by words, so events without a children's keyword may be missing.`);
        }
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        broken = true;
        missing.push(`Only events with a children's keyword are here, not those that say it only in their text: ${err.message}`);
      }
    }

    const events = [...rows.values()].flatMap((row) => row.event ?? []);
    odd += [...rows.values()].filter((row) => row.odd).length;
    if (odd) missing.push(`${odd} ${odd === 1 ? "entry" : "entries"} of ${city.name} couldn't be read.`);
    return { at, events, missing, broken };
  }

  /** One search. When a later page fails, what came before stays, and it says so. */
  private pages(city: Api, days: Days, what: Record<string, string>, end: number): Promise<Rows<Read>> {
    const query = { super_event_type: "none,umbrella", include: "location", sort: "start_time", ...(city.copies ? { data_source: "espoo_le" } : city.id === "helsinki" && { "data_source!": "espoo_le" }), ...what };
    return allPages(this.gate, city, query, days, end, (row) => readRow(city, row));
  }

  one = async (id: string): Promise<{ at: number; details: Details } | undefined> => {
    const city = this.city;
    const { at, details } = await this.gate.keep<{ at: number; details?: Details }>(
      city,
      `event ${id}`,
      async () => {
        const at = this.gate.now();
        const { status, body } = await this.gate.ask(city, `${city.url}${id}/?format=json&include=location`, { ms: 20_000, bytes: 1_000_000 }, true);
        if (status === 404) return { at };
        let raw: Raw | null | undefined;
        try {
          raw = JSON.parse(body) as Raw | null;
        } catch {
          // Said below
        }
        if (raw?.["id"] !== id || !original(wordsOf(raw["name"]))) throw this.gate.failed(city, "answered with something this server doesn't understand");
        try {
          return { at, details: detailsOf(raw) };
        } catch {
          throw new Tell(`This event's entry at ${city.name} couldn't be read. The others aren't touched by it.`);
        }
      },
      () => HOUR,
    );
    return details && { at, details };
  };
}

function isFarFrom(row: unknown, { from, to }: Days): boolean {
  let times: ReturnType<typeof timesOf>;
  try {
    times = timesOf(row as Raw);
  } catch {
    return false;
  }
  if (!times) return false;
  const last: Day = times.lastDay ?? times.day;
  return times.day > addDays(to, 1) || last < addDays(from, -1);
}
