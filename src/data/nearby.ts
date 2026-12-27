/**
 * Places near a point, from the cities' Service Map, and their opening hours by day from
 * Helsinki's Hauki. The point is a district's (points.ts), never where somebody is.
 * docs/sources.md says what was seen of both.
 */
import { createHash } from "node:crypto";
import type { Point } from "../points.ts";
import { tidy } from "../text.ts";
import { addDays, dateOf, type Day, daysBetween, isDay } from "../when.ts";
import { original, wordsOf } from "./events.ts";
import { type Gate, HOUR, type Service } from "./gate.ts";

export const KINDS = ["playground", "library", "pool", "rink", "sledding_hill", "youth_centre"] as const;
export type Kind = (typeof KINDS)[number];

export const MAP: Service & { url: string } = { id: "servicemap", name: "The cities' Service Map", most: 60, url: "https://api.hel.fi/servicemap/v2/unit/" };
export const HAUKI: Service & { url: string } = { id: "hauki", name: "Helsinki's opening hours service", most: 60, url: "https://hauki.api.hel.fi/v1/opening_hours/" };
const LIMITS = { ms: 10_000, bytes: 3_000_000 };
const STAFFED = 475;
const PADDLING = 238;
const SERVICES: Record<Kind, number[]> = { playground: [STAFFED, 389], library: [813], pool: [729, 426, PADDLING], rink: [406], sledding_hill: [1083], youth_centre: [468] };
/** Of all kinds at once: the unstaffed playgrounds would leave no room for the others */
const ALL = [STAFFED, 813, 729, 426, 406, 1083, 468];
/** A rink's condition can be years old in the data */
const FRESH_DAYS = 3;

export interface Spot {
  id: number;
  name: string;
  kinds: Kind[];
  staffed: boolean;
  /** Only full in summer */
  paddling: boolean;
  metres: number;
  address: string;
  link: string;
  /** Its opening hours in its own words, with a line for each */
  hours?: string[];
  /** What was last written about its ice or snow, when that's some days old at most */
  condition?: { day: Day; text: string };
}
export interface Spots {
  at: number;
  spots: Spot[];
  /** So far everything was read */
  metres: number;
}
/** Of one place on one day: "12:00–18:00", "closed" */
export type Hours = Record<string, string>;

type Raw = Record<string, unknown>;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((v): v is Raw => typeof v === "object" && v !== null) : []);

export class Nearby {
  private gate: Gate;
  constructor(gate: Gate) {
    this.gate = gate;
  }

  /** The nearest first. Only the point and the kinds of places are asked for */
  near = ({ lat, lon }: Point, kind: Kind | undefined): Promise<Spots> => {
    const [services, metres, most] = kind ? [SERVICES[kind], 15_000, 40] : [ALL, 5_000, 100];
    const query = new URLSearchParams({ service: services.join(","), municipality: "helsinki,espoo,vantaa,kauniainen", lat, lon, distance: String(metres), page_size: String(most), include: "observations", only: "name,location,street_address,municipality,connections,services,www" });
    return this.gate.keep(
      MAP,
      named("places", query.toString()),
      async () => {
        const at = this.gate.now();
        const { body } = await this.gate.ask(MAP, `${MAP.url}?${query}`, LIMITS);
        const { rows, count } = rowsIn(this.gate, MAP, body);
        const spots = rows.map((row) => spotOf(row, services, dateOf(at)));
        // It doesn't say so when it ignores what was asked
        if (spots.some((s) => !s || s.metres > metres * 1.05)) throw this.gate.failed(MAP, "answered with something this server doesn't understand");
        const near = (spots as Spot[]).toSorted((a, b) => a.metres - b.metres);
        return { at, spots: near, metres: count > near.length ? near.at(-1)!.metres : metres };
      },
      () => HOUR,
    );
  };

  /** What's known of these places' hours on a day, by id. One that isn't in it has none there */
  hours = (ids: number[], day: Day): Promise<Hours> => {
    const query = new URLSearchParams({ resource: ids.toSorted((a, b) => a - b).map((id) => `tprek:${id}`).join(","), start_date: day, end_date: day, page_size: "100" });
    return this.gate.keep(
      HAUKI,
      named("hours", query.toString()),
      async () => {
        const { body } = await this.gate.ask(HAUKI, `${HAUKI.url}?${query}`, LIMITS);
        const found: Hours = {};
        for (const row of rowsIn(this.gate, HAUKI, body).rows) {
          const id = list((row["resource"] as Raw | undefined)?.["origins"]).find((o) => (o["data_source"] as Raw | undefined)?.["id"] === "tprek")?.["origin_id"];
          const today = list(row["opening_hours"]).find((d) => d["date"] === day);
          const said = today && hoursOf(list(today["times"]));
          if (said && typeof id === "string") found[id] = said;
        }
        return found;
      },
      () => HOUR,
    );
  };
}

/** The storage's names can be read there: this one doesn't tell which district it was */
const named = (what: string, query: string): string => `${what} ${createHash("sha256").update(query).digest("hex").slice(0, 20)}`;

function rowsIn(gate: Gate, service: Service, body: string): { rows: Raw[]; count: number } {
  let answer: Raw | null | undefined;
  try {
    answer = JSON.parse(body) as Raw | null;
  } catch {
    // Said below
  }
  const [count, rows] = [answer?.["count"], answer?.["results"]];
  if (typeof count !== "number" || !Array.isArray(rows) || (count > 0 && !rows.length)) throw gate.failed(service, "answered with something this server doesn't understand");
  return { rows: list(rows), count };
}

function spotOf(raw: Raw, asked: number[], today: Day): Spot | undefined {
  const [id, name, metres] = [raw["id"], original(wordsOf(raw["name"])), raw["distance"]];
  const services = Array.isArray(raw["services"]) ? raw["services"].filter((s) => asked.includes(s as number)) : [];
  if (typeof id !== "number" || !name || typeof metres !== "number" || !services.length) return undefined;
  const www = wordsOf(raw["www"]);
  const own = www.en ?? original(www);
  // Its lines are what makes it readable, so they stay
  const text = list(raw["connections"]).find((c) => c["section_type"] === "OPENING_HOURS")?.["name"] as Raw | undefined;
  const hours = [text?.["en"], text?.["fi"]].find((t) => typeof t === "string" && t.trim() !== "") as string | undefined;
  const condition = list(raw["observations"])
    .flatMap((o) => {
      const at = Date.parse(String(o["time"]).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
      const words = wordsOf(o["name"]);
      const said = words.en ?? original(words);
      return said && !Number.isNaN(at) ? [{ day: dateOf(at), text: said }] : [];
    })
    .filter((c) => c.day >= addDays(today, -FRESH_DAYS))
    .toSorted((a, b) => b.day.localeCompare(a.day))[0];
  return {
    id,
    name,
    kinds: KINDS.filter((k) => SERVICES[k].some((s) => services.includes(s))),
    staffed: services.includes(STAFFED),
    paddling: services.includes(PADDLING) && !services.some((s) => s === 729 || s === 426),
    metres: Math.round(metres),
    address: original(wordsOf(raw["street_address"])) ?? "",
    link: own && /^https?:\/\/[^\s"<>]{1,150}$/.test(own) ? own : `https://palvelukartta.hel.fi/en/unit/${id}`,
    ...(hours && { hours: hours.split("\n").map(tidy).filter(Boolean).slice(0, 80) }),
    ...(condition && { condition }),
  };
}

const TIME = /^(\d\d:\d\d):\d\d$/;
/** Undefined when there's nothing in it that can be said for certain */
function hoursOf(times: Raw[]): string | undefined {
  const said = times.map((t) => {
    const state = String(t["resource_state"]).replaceAll("_", " ");
    if (state === "closed") return "closed";
    const [from, to] = [t["start_time"], t["end_time"]].map((v) => TIME.exec(String(v))?.[1]);
    const when = t["full_day"] === true ? "all day" : from && to ? `${from}–${to}${t["end_time_on_next_day"] === true ? " the next day" : ""}` : from ? `from ${from}` : to ? `until ${to}` : undefined;
    if (!when || !/^[a-z ]{1,40}$/.test(state)) return undefined;
    return state === "open" || state === "undefined" ? when : `${when} (${state})`;
  });
  if (!said.length || said.includes(undefined)) return undefined;
  return [...new Set(said)].join(", ");
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = `\\b(?:${MONTHS.join("|")})[a-z]*\\.? \\d{1,2}(?!\\d)`;
/** "24.12.2026" in the Finnish texts, "Dec. 24, 2026" in the English ones */
const DATE = `(?<![\\d.])\\d{1,2}\\.\\d{1,2}\\.\\d{4}(?!\\d)|${MONTH}, \\d{4}\\b`;
/** Also "24.–26.12.2026" and "1.6.–31.8.2026": what the first day lacks is the last one's */
const SPAN = new RegExp(`(?:(${DATE})|(?<![\\d.])(\\d{1,2})\\.(?:(\\d{1,2})\\.)?)\\s*[-–—]\\s*(${DATE})`, "i");
const ONE = new RegExp(DATE, "i");
/** A date without a year, or half of one. "28.12" can't be a time, and "8.30" isn't a date */
const LOOSE = new RegExp(`${DATE}|${MONTH}|(?<![\\d.])(?:[1-9]|[0-2]\\d|3[01])\\.(?:0?[1-9]|1[0-2])\\.(?!\\d)|(?<![\\d.])(?:2[4-9]|3[01])\\.(?:0?[1-9]|1[0-2])(?!\\d)|\\d\\.? ?(?:tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu`, "i");
/** One end only: "1.1.2027 alkaen", "until May 1, 2027" */
const OPEN_ENDED = /(?<!\p{L})(?:alkaen|lähtien|asti|saakka|mennessä|jälkeen|from|since|starting|until|till|through|after|before)(?!\p{L})/iu;
const HOURS = /\d|suljettu|kiinni|avoinna|auki|closed|open/i;

function dayIn(date: string): Day {
  const [, month, d, y] = /^([a-z]{3})[a-z]*\.? (\d+), (\d+)$/i.exec(date) ?? [];
  const [day, m, year] = month ? [d!, String(MONTHS.indexOf(month.toLowerCase()) + 1), y!] : (date.split(".") as [string, string, string]);
  return `${year}-${m.padStart(2, "0")}-${day.padStart(2, "0")}`;
}
/** The day or days a line is about, "unclear" when it has dates that aren't understood as one day or one span, or undefined without any */
function daysIn(text: string): { first: Day; last: Day; heading: boolean } | "unclear" | undefined {
  const span = SPAN.exec(text);
  const said = span?.[0] ?? ONE.exec(text)?.[0];
  const rest = said === undefined ? text : text.replace(said, " ");
  if (LOOSE.test(rest)) return "unclear";
  if (said === undefined) return undefined;
  const last = dayIn(span?.[4] ?? said);
  const first = !span ? last : span[1] ? dayIn(span[1]) : `${last.slice(0, 4)}-${(span[3] ?? last.slice(5, 7)).padStart(2, "0")}-${span[2]!.padStart(2, "0")}`;
  if (!isDay(first) || !isDay(last) || first > last || (!span && OPEN_ENDED.test(rest))) return "unclear";
  return { first, last, heading: text.endsWith(":") || !HOURS.test(rest) };
}
/** A longer time is a season, whose hours can be in the lines after it */
const HOLIDAYS = 14;

/**
 * Of a text with a line for each day, holiday or season, what's about this day: what's said of its
 * date, or else the usual lines and those of its season. Not `sure` when it can't be told: then
 * it's all but the lines that are about other days for certain.
 */
export function linesFor(lines: string[], day: Day): { lines: string[]; sure: boolean } {
  type Part = { text: string[]; days?: { first: Day; last: Day }; short: boolean; heading: boolean };
  const parts: Part[] = [{ text: [], short: false, heading: false }];
  const all = lines.map((text) => ({ text, days: daysIn(text) }));
  // A holiday's own line stands alone, and the lines after a heading or a season belong to it
  let open = parts[0]!;
  for (const { text, days } of all) {
    if (days === "unclear") continue;
    if (!days) open.text.push(text);
    else {
      const part: Part = { text: [text], days, short: daysBetween(days.first, days.last) <= HOLIDAYS, heading: days.heading };
      parts.push(part);
      if (part.heading || !part.short) open = part;
    }
  }
  const holds = ({ days }: Part): boolean => !days || (days.first <= day && days.last >= day);
  const exact = parts.filter((p) => p.days && p.short && holds(p));
  if (exact.length) return { lines: exact.flatMap((p) => p.text), sure: true };
  // Lines after a holiday, after a season's own hours or after another heading may be of all year
  const doubtful = parts.some((p) => !holds(p) && (p.text.slice(1).some((l) => l.endsWith(":")) || p.text.length > (p.short ? 2 : p.heading ? Number.POSITIVE_INFINITY : 1)));
  if (doubtful || all.some((l) => l.days === "unclear")) {
    const others = new Set(parts.filter((p) => !holds(p) && p.short && !p.heading).flatMap((p) => p.text));
    return { lines: lines.filter((l) => !others.has(l)), sure: false };
  }
  return { lines: parts.filter(holds).flatMap((p) => p.text), sure: true };
}
