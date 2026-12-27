/** One event as this program keeps it, and how it's read from the cities' data. */
import { cut, plain, tidy } from "../text.ts";
import { clock, dateOf, type Day, isDay, sayDay, withYear } from "../when.ts";

export type Language = "fi" | "sv" | "en";
export type Words = Partial<Record<Language, string>>;

export interface Event {
  id: string;
  name: Words;
  /** The start of its short text */
  short: Words;
  place: string;
  placeId: string;
  city: string;
  /** Its city, and in Helsinki its districts, in small letters */
  areas: string[];
  day: Day;
  /** Undefined when the data has only a date */
  time?: string;
  /** Undefined when the data has none */
  lastDay?: Day;
  until?: string;
  /** The moment it's over, if that's known */
  over?: number;
  /** One date of several */
  series: boolean;
  ages?: Ages;
  free: boolean;
  prices: string[];
  /** Something costs, and it may not say how much */
  paid: boolean;
  /** Marked as one for children, or found by its words */
  why: "keyword" | "words";
  /** Free in the data, with a price in its text */
  named?: true;
  /** One of a club's or a playground's sessions */
  regular?: true;
  out?: "off" | "hobby";
  /** Of a source without an open licence, whose events come with their link and their first words */
  link?: string;
}
/** What kids_event says about one. Whatever is missing is told as missing. */
export interface Details {
  name: Words;
  off: boolean;
  /** When, each as a finished text */
  when: string[];
  series: boolean;
  where: string;
  prices: { price: string; what?: string }[];
  /** The data calls all of it free */
  free: boolean;
  /** … and its text or an offer names a price */
  named?: boolean;
  paid: boolean;
  ages?: Ages;
  signUp?: string;
  about?: string;
  link?: string;
  /** What makes it one for children */
  marked?: string;
  organiser?: string;
}
export type Ages = { least?: number; most?: number };

type Raw = Record<string, unknown>;
const LANGUAGES = ["fi", "sv", "en"] as const;

/** A text in the languages it has. An empty one is one that it doesn't have. */
export function wordsOf(value: unknown): Words {
  const all: Words = {};
  for (const l of LANGUAGES) {
    const text = (value as Raw | null | undefined)?.[l];
    if (typeof text === "string" && plain(text)) all[l] = plain(text);
  }
  return all;
}
/** The name it was given: in Finnish, or in the language it has */
export const original = (w: Words): string | undefined => w.fi ?? w.sv ?? w.en;

/** `…/keyword/yso:p4354/?format=json` */
export const idIn = (value: unknown): string | undefined => {
  const link = (value as Raw | null)?.["@id"];
  return typeof link === "string" ? /\/([^/]+)\/(?:\?[^/]*)?$/.exec(link)?.[1] : undefined;
};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The children's keywords of both cities, with what they say */
export const KEYWORDS: Record<string, string> = {
  "yso:p4354": "children",
  "yso:p13050": "families with children",
  "yso:p4363": "families",
  "yso:p2357": "children in a family",
  "yso:p20513": "families with babies",
  "yso:p15937": "babies",
  "yso:p27455": "toddlers",
  "yso:p16485": "school children",
  "yso:p8105": "playgrounds",
  "yso:p5201": "exercise for families",
  "espoo:a1": "families with children",
};
export const markedAs = (raw: Raw): string[] => [...new Set([...list(raw["keywords"]), ...list(raw["audience"])].map(idIn).flatMap((id) => (id && KEYWORDS[id] ? [KEYWORDS[id]] : [])))];

/** Not people without children, childhood, carers’ families, or "superhelppo" */
const CHILDREN: Record<Language, RegExp> = {
  fi: /(?<!\p{L})(?:koulu)?laps(?!etto|uu)|lasten|(?<!hoito|sijais|su)perhe(?!hoit|vapa)|vauv|taaper|koululais|leikkipuisto/iu,
  sv: /(?<!\p{L})barn(?!lös)|(?<!vårdar)familj|bebis|lekpark/iu,
  en: /\b(?:child(?!hood|less|free)|kids?\b|famil(?:y|ies)\b|bab(?:y|ies)\b|toddler)/iu,
};
export const isAbout = (...texts: Words[]): boolean => texts.some((w) => LANGUAGES.some((l) => w[l] !== undefined && CHILDREN[l].test(w[l])));

const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
/** Many fill in 0–0 or 0–99 for "no limit", and that's no age */
export function agesOf(raw: Raw): Ages | undefined {
  const least = number(raw["audience_min_age"]) || undefined;
  const top = number(raw["audience_max_age"]) || undefined;
  const most = top !== undefined && top >= 99 ? undefined : top;
  return least === undefined && most === undefined ? undefined : { ...(least !== undefined && { least }), ...(most !== undefined && { most }) };
}
export const fits = (ages: Ages | undefined, age: number): boolean => ages === undefined || (age >= (ages.least ?? 0) && age <= (ages.most ?? 99));

/** "7 €", "10 euroa", "€5", and not "0 €" */
export const namesPrice = (...texts: Words[]): boolean => texts.some((w) => Object.values(w).some((t) => /[1-9]\d*(?:[.,]\d+)?\s*(?:€|eur)|€\s?[1-9]|\d[.,](?:[1-9]\d|\d[1-9])\s*(?:€|eur)/i.test(t)));

interface Offer {
  free: boolean;
  price?: Words;
  what: Words;
}
/** Some put a web address where the price goes */
export const offersOf = (raw: Raw): Offer[] =>
  list(raw["offers"]).map((value) => {
    const o = value as Raw;
    const price = Object.fromEntries(Object.entries(wordsOf(o["price"])).filter(([, text]) => !/^https?:\S+$/i.test(text))) as Words;
    return { free: o["is_free"] === true, ...(original(price) && { price }), what: wordsOf(o["description"]) };
  });

export interface Times {
  day: Day;
  time?: string;
  lastDay?: Day;
  until?: string;
  over?: number;
}
function momentOf(value: unknown): { day: Day; at?: number } | undefined {
  if (typeof value !== "string") return undefined;
  if (isDay(value)) return { day: value };
  // A time without its zone could be anywhere's
  const at = /T.+(?:Z|[+-]\d\d:?\d\d)$/.test(value) ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at) ? undefined : { day: dateOf(at), at };
}
const MIDNIGHT = "00:00";
/** An end, which at midnight is the day before's */
function endOf({ day, at }: { day: Day; at?: number }): { day: Day; time?: string } {
  if (at === undefined) return { day };
  return clock(at) === MIDNIGHT ? { day: dateOf(at - 1), time: "24:00" } : { day, time: clock(at) };
}
/** Undefined without a start. From midnight to midnight is how some programs write whole days: then there's no time. */
export function timesOf(raw: Raw): Times | undefined {
  const start = momentOf(raw["start_time"]);
  if (!start) return undefined;
  const end = momentOf(raw["end_time"]);
  const time = start.at === undefined ? undefined : clock(start.at);
  // Before its start, it's a mistake in the data
  if (!end || end.day < start.day || (end.at !== undefined && start.at !== undefined && end.at < start.at)) return { day: start.day, ...(time && { time }) };
  if (end.at === undefined) return { day: start.day, ...(time && { time }), lastDay: end.day };
  // One that goes on past midnight is still the evening's
  const night = start.at !== undefined && end.at - start.at < 12 * 3_600_000;
  const lastDay = night ? start.day : dateOf(Math.max(end.at - 1, start.at ?? 0));
  const until = endOf({ day: end.day, at: end.at }).time!;
  if (time === MIDNIGHT && until === "24:00") return { day: start.day, lastDay, ...(end.at > start.at! && { over: end.at }) };
  return { day: start.day, ...(time && { time }), lastDay, until, over: end.at };
}

/**
 * "PERUTTU: Lumipaja", "Lumipaja (peruttu)", "PERUTTU/CANCELLED Lumipaja": at the start or
 * the end of a name, with a sign beside it or in capitals. "Peruttu joulu" is a show.
 */
const OFF = (() => {
  const [word, sign, none] = ["(?:peru(?:ttu|utettu|utunut)|cancell?ed|inställ[dt])", "[:\\-–—/!()\\[\\]]", "[^\\p{L}\\p{N}]*"];
  const words = `${word}(?:\\s*/\\s*${word})*(?!\\p{L})`;
  // The longest first: a slash between two of them is also a sign
  const both = `${word}(?:\\s*/\\s*${word})+(?!\\p{L})`;
  const signed = new RegExp(`^${none}(?:${both}|${words}(?=\\s*${sign}))|(?:${sign}\\s*${words}|(?<!\\p{L})${words}(?=\\s*${sign}))${none}$`, "giu");
  const capitals = words.replaceAll(word, "(?:PERU(?:TTU|UTETTU|UTUNUT)|CANCELL?ED|INSTÄLL[DT])");
  return [signed, new RegExp(`^${none}${capitals}|(?<!\\p{L})${capitals}${none}$`, "gu")];
})();
/** "PERUTTU: Lumipaja", which is how all of them say it */
export const saysOff = (name: Words): boolean => Object.values(name).some((n) => OFF.some((off) => n.search(off) >= 0));
/** All of them: behind one there can be another */
export function withoutOff(name: string): string {
  const less = OFF.reduce((text, off) => text.replace(off, ""), name);
  return less === name ? name : withoutOff(less);
}
export const isOff = (raw: Raw): boolean => ["EventCancelled", "EventPostponed"].includes(String(raw["event_status"])) || saysOff(wordsOf(raw["name"]));

/** With both days when there are two */
export function sayTimes({ day, time, lastDay, until }: Times): string {
  const at = (when: Day, clocked?: string): string => withYear(when) + (clocked ? ` ${clocked}` : "");
  if (lastDay !== undefined && lastDay !== day) return `${at(day, time)} – ${at(lastDay, until)}`;
  return `${withYear(day)}, ${time ? time + (until ? `–${until}` : "") : "time not given"}`;
}

const web = (value: unknown): string | undefined => {
  const url = typeof value === "string" ? URL.parse(value.trim()) : null;
  return url && /^https?:$/.test(url.protocol) && !/["<>\s]/.test(url.href) ? url.href : undefined;
};
/** English when there is any: that's what the assistant reads best */
const readable = (w: Words): string | undefined => w.en ?? w.fi ?? w.sv;

/** Of one offer beside others that say more */
export const UNPRICED = "costs something, price not given";

/** The day on which sign-up ends */
export const lastDayIn = (value: unknown): Day | undefined => {
  const at = momentOf(value);
  return at && endOf(at).day;
};

/** One event as a city gives it, with everything */
export function detailsOf(raw: Raw): Details {
  const place = placeOf(raw);
  const offers = offersOf(raw);
  const times = timesOf(raw);
  const ages = agesOf(raw);
  const marked = markedAs(raw);
  const about = readable(wordsOf(raw["description"])) ?? readable(wordsOf(raw["short_description"]));
  const links = Object.values((raw["info_url"] ?? {}) as Raw);
  const link = web((raw["info_url"] as Raw | null)?.["en"]) ?? links.map(web).find(Boolean);
  const day = (value: unknown): string | undefined => {
    const at = momentOf(value);
    return at && `${sayDay(at.day)}${at.at === undefined ? "" : ` ${clock(at.at)}`}`;
  };
  const lastly = (value: unknown): string | undefined => {
    const at = momentOf(value);
    const end = at && endOf(at);
    return end && [sayDay(end.day), end.time].filter(Boolean).join(" ");
  };
  const [opens, closes, form] = [day(raw["enrolment_start_time"]), lastly(raw["enrolment_end_time"]), web(raw["event_registration_link"])];
  const signUp = [opens && `from ${opens}`, closes && `until ${closes}`, form && `at ${form}`].filter(Boolean).join(" ");
  const organiser = original(wordsOf(raw["provider"]));
  const partly = offers.some((o) => o.free || o.price);
  return {
    name: wordsOf(raw["name"]),
    off: isOff(raw),
    when: times ? [sayTimes(times)] : [],
    series: raw["super_event"] != null,
    where: [place.name, place.address].filter(Boolean).join(", "),
    prices: offers.flatMap((o) => (o.price || (partly && offers.length > 1) ? [{ price: o.price ? readable(o.price)! : o.free ? "free" : UNPRICED, ...(readable(o.what) && { what: readable(o.what)! }) }] : [])),
    free: offers.length > 0 && offers.every((o) => o.free),
    named: namesPrice(wordsOf(raw["short_description"]), wordsOf(raw["description"]), ...offers.flatMap((o) => [o.what, o.price ?? {}])),
    paid: offers.some((o) => !o.free),
    ...(ages && { ages }),
    ...(signUp && { signUp }),
    ...(about && { about }),
    ...(link && { link }),
    ...(marked.length > 0 && { marked: marked.join(", ") }),
    ...(organiser && { organiser }),
  };
}

export interface Place {
  name: string;
  id: string;
  address: string;
  city: string;
  areas: string[];
}
export function placeOf(raw: Raw): Place {
  const l = (raw["location"] ?? {}) as Raw;
  const divisions = list(l["divisions"]) as { type?: unknown; name?: unknown }[];
  const city = original(wordsOf(divisions.find((d) => d.type === "muni")?.name)) ?? original(wordsOf(l["address_locality"])) ?? "";
  const street = original(wordsOf(l["street_address"])) ?? "";
  const code = typeof l["postal_code"] === "string" ? tidy(l["postal_code"]) : "";
  return {
    name: original(wordsOf(l["name"])) ?? "",
    id: typeof l["id"] === "string" ? l["id"] : "",
    address: [street, [code, city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    city,
    areas: [...new Set([city, ...divisions.flatMap((d) => Object.values(wordsOf(d.name)))].map((n) => n.toLowerCase()))].filter(Boolean),
  };
}

/** What's kept of each: hundreds of them are one value in the storage, which has a limit for its size */
const SHORT = 200;
const NAME = 150;
/** All prices together: far more than a line shows */
const PRICES = 120;
const start = (words: Words, most: number): Words => Object.fromEntries(Object.entries(words).map(([l, text]) => [l, cut(text, most)]));
function firstOf(prices: string[]): string[] {
  let room = PRICES;
  return prices.flatMap((p) => {
    if (room <= 0) return [];
    const text = cut(p, room);
    room -= p.length;
    return [text];
  });
}
/** Undefined when it isn't for children. Throws when it isn't an event as we know them. */
export function readEvent(value: unknown): Event | undefined {
  const raw = value as Raw;
  const id = raw["id"];
  const name = wordsOf(raw["name"]);
  const off = isOff(raw);
  if (typeof id !== "string" || !original(name)) throw new Error("Not an event");
  const short = wordsOf(raw["short_description"]);
  const marked = markedAs(raw).length > 0;
  const ages = agesOf(raw);
  if ((!marked && !isAbout(name, short)) || (ages?.least ?? 0) >= 18) return undefined;
  const times = timesOf(raw);
  // One that was put off can have lost its date
  if (!times && !off) throw new Error("No start");
  if (!times) return undefined;
  const place = placeOf(raw);
  const offers = offersOf(raw);
  const free = offers.length > 0 && offers.every((o) => o.free);
  return {
    id,
    name: start(name, NAME),
    short: start(short, SHORT),
    place: place.name,
    placeId: place.id,
    city: place.city,
    areas: place.areas,
    ...times,
    series: raw["super_event"] != null,
    ...(ages && { ages }),
    free,
    prices: free ? [] : firstOf([...new Set(offers.flatMap((o) => (o.free || !o.price ? [] : [original(o.price)!])))]),
    paid: offers.some((o) => !o.free),
    why: marked ? "keyword" : "words",
    ...(free && namesPrice(short, wordsOf(raw["description"]), ...offers.flatMap((o) => [o.what, o.price ?? {}])) && { named: true as const }),
    ...(off ? { out: "off" as const } : list(raw["hobby_categories"]).length > 0 && { out: "hobby" as const }),
  };
}
