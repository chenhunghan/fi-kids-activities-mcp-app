/** What each tool finds, and how it's said. */
import { type Area, areaAsked } from "./areas.ts";
import { type Event, fits, original, UNPRICED, withoutOff } from "./data/events.ts";
import type { Found, Reader } from "./data/reader.ts";
import { readerOf, type Sources } from "./data/readers.ts";
import { CHARACTERS, count, isIn, LINES, type Maybe, NAME, readAt, REASON, sayAges, type SayRead, sayPrice, unplaced, whyOf } from "./say.ts";
import { MOST_TEXT, type News, type Post, type VenueName, VENUES, type When } from "./data/venues.ts";
import { type AskedHobbies, hobbies } from "./hobbies.ts";
import { type AskedPlaces, places } from "./places.ts";
import { Tell } from "./tell.ts";
import { cut, quote } from "./text.ts";
import { addDays, type AskedDays, dateOf, type Day, type Days, daysAsked, daysBetween, sayDay, sayLongDay, saySpan } from "./when.ts";

export interface Asked extends AskedDays {
  area?: Maybe<string>;
  age?: Maybe<number>;
  freeOnly?: Maybe<boolean>;
  words?: Maybe<string>;
  page?: Maybe<number>;
}

/** Of a page's lines, for what runs for longer */
const LONG_LINES = 5;
/** Up to three days on end are still an event of those days */
const FEW_DAYS = 3;
const PLACE = 60;
const DESCRIPTION = 1500;
/** Of a source without an open licence, in a list */
const FIRST_WORDS = 120;

/** Every event of one source is compared with those of the others, and for a month that's a million times */
const plainNames = new WeakMap<Event, string>();
/** For comparing names: without its signs, without "PERUTTU" before it, and without a date at its end */
const plainName = (e: Event): string => {
  const known = plainNames.get(e);
  if (known !== undefined) return known;
  const name = withoutOff(original(e.name) ?? "")
    .toLowerCase()
    .replace(/\s*(?:(?<!\p{L})\p{L}{2}\s*)?\d{1,2}\.\s?\d{1,2}\.(?:\d{4})?\s*$/u, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
  plainNames.set(e, name);
  return name;
};
const isLong = (e: Event): boolean => e.lastDay !== undefined && daysBetween(e.day, e.lastDay) >= FEW_DAYS;
const lastDayOf = (e: Event): Day => e.lastDay ?? e.day;
/** Weekly mornings with the playground's own people, and a parish's clubs: more than half of all there is on weekdays */
const isRegular = (e: Event): boolean => e.regular === true || (e.series && /^leikkipuisto/i.test(e.place));

interface Kind {
  dated: Line[];
  regular: Line[];
  long: Line[];
}
interface Line {
  /** Its heading, for those with one */
  day: Day;
  text: string;
}

export class Answers {
  private sources: Sources;
  private now: () => number;
  private sayRead: SayRead;

  constructor(sources: Sources, now: () => number = Date.now, sayRead: SayRead = readAt) {
    this.sources = sources;
    this.now = now;
    this.sayRead = sayRead;
  }

  async find(asked: Asked): Promise<string> {
    const now = this.now();
    const days = daysAsked(asked, now);
    const area = areaAsked(asked.area);
    const { read, missing } = await this.read(days, area);

    const then = merged(read.map((r) => r.found.events)).filter((e) => e.day <= days.to && lastDayOf(e) >= days.from);
    const here = then.filter((e) => isIn(e, area));
    const [off, hobbies] = (["off", "hobby"] as const).map((out) => here.filter((e) => e.out === out).length) as [number, number];
    const on = here.filter((e) => !e.out);
    const over = on.filter((e) => e.over !== undefined && e.over <= now);
    const all = on.filter((e) => !over.includes(e));

    const age = asked.age === "" || asked.age == null ? undefined : asked.age;
    const words = (asked.words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const byAge = age === undefined ? all : all.filter((e) => fits(e.ages, age));
    const byPrice = asked.freeOnly ? byAge.filter((e) => e.free) : byAge;
    const found = byPrice.filter((e) => says(e, words));

    /** As they'd be counted in a list: one with several dates is one */
    const n = (events: Event[]): number => linesOf(events.filter((e) => !isLong(e)), days).length + events.filter(isLong).length;
    const kind: Kind = { dated: linesOf(found.filter((e) => !isLong(e) && !isRegular(e)), days), regular: linesOf(found.filter((e) => !isLong(e) && isRegular(e)), days), long: longLines(found.filter(isLong), days) };
    const [dated, regular, long] = [kind.dated.length, kind.regular.length, kind.long.length];
    const pages = pagesOf(kind);
    const page = asked.page || 1;
    if (page > pages.length) throw new Tell(pages.length === 1 ? "There's only 1 page." : `There are only ${pages.length} pages.`);

    const where = area?.district ? `${area.district} in Helsinki` : (area?.city ?? "Helsinki, Espoo and Vantaa");
    const head = [`For children, ${saySpan(days)}, ${where}. Found ${[`${dated} on ${days.from === days.to ? "this day" : "these days"}`, regular && count(regular, "regular session"), long && `${long} that ${long === 1 ? "runs" : "run"} for longer`].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1")}.`];
    if (missing.length) head.push(`NOT ALL: ${missing.map((m) => cut(m, REASON)).join(" ")}`);
    if (found.length) {
      const none = "No ages on a line: the data gives none";
      head.push([age === undefined ? `${none}.` : `Age ${age}: ${all.length - byAge.length} left out whose ages don't fit. ${none}, so check whether it suits.`, found.some((e) => e.why === "words") && "* found by words in its text, not by a children's keyword.", asked.freeOnly && FREE].filter(Boolean).join(" "));
    } else {
      const least = [
        words.length > 0 && byPrice.length > 0 && `Without the words, which are looked for as they're written, there are ${n(byPrice)}.`,
        words.length === 0 && asked.freeOnly && byAge.length > 0 && `${count(n(byAge), "isn't", "aren't")} called free. ${FREE}`,
        words.length === 0 && !asked.freeOnly && age !== undefined && all.length > 0 && `The ages of all ${n(all)} don't fit.`,
      ].filter(Boolean);
      head.push(["Nothing in the data for this.", ...least, area?.district && `The data names districts in its own way: Helsinki as a whole has ${await this.inHelsinki(read, days, now)}.`].filter(Boolean).join(" "));
    }

    const left = [hobbies && count(hobbies, "hobby course"), off && `${off} cancelled`, over.length && `${over.length} already over today`, ...unplaced(then.filter((e) => !e.out && !(e.over !== undefined && e.over <= now)), area)].filter(Boolean);
    const when = this.sayRead(Math.min(...read.map((r) => r.found.at)), Math.max(...read.map((r) => r.reader.hours)));
    const foot = [
      left.length && `Left out: ${left.join(", ")}.`,
      area?.district && "Museums' and theatres' own events have no district: ask for Helsinki to get them.",
      "Not covered: other towns, Facebook, Tiketti, cinemas, other parishes than Vantaa's and most places' own pages. kids_venue_news has news of museums, kids_places playgrounds and pools, kids_hobbies courses.",
      `Data: ${sourcesOf(read.map((r) => r.reader))}. ${when[0]!.toUpperCase()}${when.slice(1)}.`,
    ].filter(Boolean);
    return [...head, "", ...pages[page - 1]!, ...(pages.length > 1 ? [`Page ${page} of ${pages.length}.`, ""] : []), foot.join(" ")].join("\n");
  }

  /** What the sources that can have something give, all asked at once. One that fails is told, and all of them failing is no answer. */
  private async read(days: Days, area: Area | undefined): Promise<{ read: { reader: Reader; found: Found }[]; missing: string[] }> {
    const readers = this.sources.readers.filter((r) => !area || (r.cities.includes(area.city) && (!area.district || r.districts)));
    const results = await Promise.allSettled(readers.map((r) => r.find(days)));
    const read: { reader: Reader; found: Found }[] = [];
    const missing: string[] = [];
    for (const [i, r] of results.entries()) {
      const reader = readers[i]!;
      if (r.status === "fulfilled") {
        read.push({ reader, found: r.value });
        missing.push(...r.value.missing);
        continue;
      }
      missing.push(whyOf(r.reason));
      try {
        const copies = await reader.instead?.(days);
        if (!copies) continue;
        read.push({ reader: copies.from, found: copies.found });
        missing.push(copies.says, ...copies.found.missing);
      } catch (err) {
        // The other one's trouble is told where it's asked for itself
        whyOf(err);
      }
    }
    if (!read.length) throw new Tell(`Nothing could be looked up. ${missing.join(" ")}`);
    return { read, missing: [...new Set(missing)] };
  }

  private inHelsinki = async (read: { found: Found }[], days: Days, now: number): Promise<number> => merged(read.map((r) => r.found.events)).filter((e) => !e.out && e.day <= days.to && lastDayOf(e) >= days.from && e.city === "Helsinki" && !(e.over !== undefined && e.over <= now)).length;

  async event({ id }: { id: string }): Promise<string> {
    const wanted = id.trim();
    if (!ID.test(wanted) || wanted.length > 80) throw new Tell(`${quote(wanted, 60)} isn't an event's id. kids_find gives them at the end of each line.`);
    const reader = readerOf(this.sources.readers, wanted);
    const answer = await reader.one(wanted);
    if (!answer) throw new Tell(`There's no event ${wanted} any more. Look for it again with kids_find.`);
    const d = answer.details;
    const name = original(d.name)!;
    const price = d.free ? (d.named ? "free in the data, but its text names a price: see below" : "free") : d.prices.length ? d.prices.slice(0, 8).map((p) => `${p.price === "free" || p.price === UNPRICED ? p.price : quote(p.price, 300)}${p.what ? ` (${quote(p.what, 100)})` : ""}`).join("; ") : d.paid ? "it costs something, and the data doesn't say how much" : "not given";
    return [
      d.off && "CANCELLED or postponed.",
      cut(name, 200),
      d.name.en && d.name.en !== name && `In English: ${cut(d.name.en, 200)}`,
      `When: ${d.when.length ? `${d.when.slice(0, 12).join("; ")}${d.when.length > 12 ? `; and ${d.when.length - 12} more` : ""}` : "not given"}`,
      d.series && "One date of a series: kids_find with other days shows more of them.",
      `Where: ${cut(d.where, 200) || "not given"}`,
      `Price: ${price}`,
      `Ages: ${d.ages ? sayAges(d.ages) : "not given"}`,
      `Sign-up: ${d.signUp ? cut(d.signUp, 400) : "nothing about it in the data"}`,
      `About: ${d.about ? quote(d.about, DESCRIPTION) : "nothing in the data"}`,
      `Link: ${d.link ?? "none in the data"}`,
      `For children: ${d.marked ? `marked "${d.marked}" in the data` : "the data doesn't say so, only its words"}.${d.organiser ? ` Organiser: ${quote(d.organiser, 100)}` : ""}`,
      `Data: ${reader.credit}, ${this.sayRead(answer.at, reader.hours)}. Check the link before you go.`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  hobbies = (asked: AskedHobbies): Promise<string> => hobbies(this.sources, asked, this.now(), this.sayRead);
  places = (asked: AskedPlaces): Promise<string> => places(this.sources, asked, this.now(), this.sayRead);

  async news({ venue, days }: { venue?: Maybe<VenueName>; days?: Maybe<number> }): Promise<string> {
    const names = venue ? [venue] : [...VENUES];
    const today = dateOf(this.now());
    const lasts = days || 30;
    const results = await Promise.allSettled(names.map((name) => this.sources.venues.news(name)));
    if (venue && results[0]!.status === "rejected") throw new Tell(whyOf(results[0]!.reason));
    const most = venue ? 12 : 3;
    const parts = results.map((r, i) => {
      const name = names[i]!;
      if (r.status === "rejected") return `${name}: ${whyOf(r.reason)}`;
      return newsOf(name, r.value, { today, first: addDays(today, 1 - lasts), lasts, most, characters: venue ? MOST_TEXT : FIRST_WORDS });
    });
    const read = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.at] : []));
    if (!read.length) throw new Tell(`Nothing could be looked up. ${parts.join(" ")}`);
    const only = names.filter((n) => n === "Ateneum" || n === "Kiasma");
    return [
      `News of ${venue ?? "museums and other places"}, the last ${lasts === 1 ? "day" : `${lasts} days`}. A post's date isn't the day when something happens: that's in its text, or on its page.`,
      ...parts,
      "",
      [
        only.length && `${only.join(" and ")}: only their news. Their workshops are on ${only.map((n) => `https://${n.toLowerCase()}.fi`).join(" and ")}, which this server doesn't read: look there if you can search the web.`,
        "Not covered: other places, such as Taidehalli, whose events kids_find has as far as Museot.fi lists them.",
        `From the places' own sites, ${this.sayRead(Math.min(...read), 6)}.`,
      ]
        .filter(Boolean)
        .join(" "),
    ].join("\n");
  }
}

/** "helsinki:agptw7lcha", "jiiri:41afdd0e-2fec-…", "hkm:wp-1385". All that were seen are like this, and little that somebody could write instead is */
const ID = /^[a-z][a-z_]*:[a-z\d]+(?:-[a-z\d]+)*$/;
const FREE = 'Free is only what the data calls free. One that\'s free for children alone isn\'t in this, and one that is can still cost something for a part: kids_event has its text.';

/** Those with a licence as it asks, and the places' own pages by their short names */
const sourcesOf = (readers: Reader[]): string => {
  const own = readers.flatMap((r) => r.own ?? []);
  return [...new Set(readers.flatMap((r) => (r.own ? [] : [r.credit]))), ...(own.length ? [`own pages of ${own.join(", ")}`] : [])].join("; ");
};

const says = (e: Event, words: string[]): boolean => {
  const text = [...Object.values(e.name), ...Object.values(e.short), e.place].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
};

/** Words of a place's name that many places have */
const COMMON = /^(?:ja|och|and|the|helsin\w*|espoo\w*|esbo|vanta\w*|vanda|kaupungin\p{L}*|museo|museet|museum|taidemuseo|teatteri|teater\w*|theatre|kirjasto|library|kirkko|kyrkan?|seurakunta\p{L}*|talo|sali|halli|koulu|puisto|leikkipuisto|uimahalli|nuorisotalo|keskus|kulttuurikeskus|näyttelykeskus|näyttämö|scenen?|stora)$/u;
const KIND = /(kirjasto|kirkko|seurakunta|museo|teatteri|puisto|halli|koulu)\p{L}*/gu;
const wordsIn = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
/** "Tikkurila" and "Tikkurilan" */
const alike = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)));
/** Whether two sources can mean the same place. Undefined when one of them names none */
function samePlace(a: Event, b: Event, { byName = true } = {}): boolean | undefined {
  const [one, other] = [a, b].map((e) => (e.place === "place not given" ? "" : e.place.toLowerCase())) as [string, string];
  if (!one || !other) return undefined;
  if (one === other) return true;
  // A library and a church can both have the name of their part of the town
  const kinds = [one, other].map((p) => [...p.matchAll(KIND)].map((m) => m[1]!)) as [string[], string[]];
  const [mine, theirs] = [one, other].map((p) => wordsIn(p).filter((w) => !COMMON.test(w))) as [string[], string[]];
  if (mine.some((w) => theirs.some((v) => alike(w, v)))) return !kinds[0].length || !kinds[1].length || kinds[0].some((k) => kinds[1].includes(k));
  if (!byName) return false;
  // An event that's called after its place is there, whatever else the other source calls it
  const name = wordsIn(original(a.name) ?? "");
  return [...mine, ...theirs].some((w) => w.length > 3 && name.some((n) => alike(n, w)));
}
/** Another source's entry of the same event: nothing that a parent could choose by tells them apart. It may lack the time or the ages. */
function isSame(first: Event, e: Event): boolean {
  if (isOff(first) !== isOff(e)) return false;
  if (first.city !== e.city || plainName(first) !== plainName(e) || first.day > lastDayOf(e) || lastDayOf(first) < e.day) return false;
  if (first.ages && e.ages && sayAges(first.ages) !== sayAges(e.ages)) return false;
  if (e.time && first.time !== e.time) return false;
  return samePlace(first, e) ?? e.time !== undefined;
}
const isOff = (e: Event): boolean => e.out === "off";
/** What one source says is cancelled can still be on in another one. Only an entry that's surely about the same: all of its days, the same place, and no other time or ages */
function isCalledOff(off: Event, e: Event): boolean {
  if (off.city !== e.city || plainName(off) !== plainName(e) || e.day < off.day || lastDayOf(e) > lastDayOf(off)) return false;
  if (off.ages && e.ages && sayAges(off.ages) !== sayAges(e.ages)) return false;
  return (!off.time || !e.time || off.time === e.time) && samePlace(off, e, { byName: false }) === true;
}
/** The same event comes once, also when two sources have it, or one of them twice. The first one stays. */
function merged(all: Event[][]): Event[] {
  // A source that has it once more, and not as cancelled, knows better
  const off = all.flatMap((list) => list.filter((e) => isOff(e) && !list.some((o) => !isOff(o) && isCalledOff(e, o))));
  // Before anything else, or a cancelled day would hide another source's entry that goes on after it
  const lists = all.map((list) => list.filter((e) => isOff(e) || !off.some((o) => isCalledOff(o, e))));
  const ids = new Set<string>();
  const starts = new Set<string>();
  const kept: Event[] = [];
  for (const [i, list] of lists.entries()) {
    const before = [...kept];
    for (const e of list) {
      const name = plainName(e);
      const start = `${e.placeId || e.place}|${e.day} ${e.time}|${name}|${e.ages && sayAges(e.ages)}|${isOff(e)}`;
      // An entry with several days has one id for all of them
      const one = `${e.id} ${e.day} ${e.time}`;
      if (ids.has(one) || starts.has(start)) continue;
      if (i > 0 && before.some((b) => isSame(b, e))) continue;
      ids.add(one);
      starts.add(start);
      kept.push(e);
    }
  }
  return kept;
}

function rest(e: Event): string {
  const place = e.place ? `${cut(e.place, PLACE)}${e.city ? `, ${e.city}` : ""}` : e.city || "place not given";
  return [place, sayPrice(e), e.ages && `ages ${sayAges(e.ages)}`].filter(Boolean).join(" · ");
}
const nameOf = (e: Event): string => `${cut(original(e.name)!, NAME)}${e.why === "words" ? "*" : ""}`;
const source = (e: Event): string => [e.link && original(e.short) && quote(original(e.short)!, FIRST_WORDS), e.link, e.id].filter(Boolean).join(" · ");

const hours = (e: Event): string => (e.time ? e.time + (e.until ? `–${e.until}` : "") : "time not given");
/** With both ends when it goes on to another day, and with its first day when that's before those asked for */
const times = (e: Event, from: Day): string => (lastDayOf(e) === e.day ? hours(e) : `${e.day < from ? `since ${sayDay(e.day)} ` : ""}${e.time ? `${e.time} ` : ""}until ${sayDay(lastDayOf(e))}${e.until ? ` ${e.until}` : ""}`);

/** One line for each event, with its other dates. In order of time. */
function linesOf(events: Event[], { from }: Days): Line[] {
  const groups = new Map<string, Event[]>();
  const shown = (e: Event): Day => (e.day < from ? from : e.day);
  const clockOf = (e: Event): string => (e.day < from ? "" : (e.time ?? "99"));
  for (const e of events.toSorted((a, b) => shown(a).localeCompare(shown(b)) || clockOf(a).localeCompare(clockOf(b)) || (original(a.name) ?? "").localeCompare(original(b.name) ?? ""))) {
    const key = [plainName(e), e.placeId || e.place, rest(e)].join("|");
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].map(([e, ...others]) => {
    const also = others.slice(0, 4).map((o) => [o.day !== e!.day && o.day >= from && sayDay(o.day).split(" ").slice(0, 2).join(" "), (o.day === e!.day || times(o, from) !== times(e!, from)) && times(o, from)].filter(Boolean).join(" "));
    const more = others.length - also.length;
    return { day: shown(e!), text: [`${times(e!, from)} ${nameOf(e!)}`, rest(e!), also.length && `also ${also.join(", ")}${more ? ` and ${count(more, "more time")}` : ""}`, source(e!)].filter(Boolean).join(" · ") };
  });
}

/** Those that end first at the top */
const longLines = (events: Event[], { from, to }: Days): Line[] =>
  events
    .toSorted((a, b) => lastDayOf(a).localeCompare(lastDayOf(b)) || a.day.localeCompare(b.day))
    .map((e) => {
      const [, n, month] = sayDay(lastDayOf(e)).split(" ");
      const starts = e.day > from ? `from ${sayDay(e.day)} ` : "";
      return { day: to, text: `${starts}until ${n} ${month}${daysBetween(to, lastDayOf(e)) > 300 ? ` ${lastDayOf(e).slice(0, 4)}` : ""} ${nameOf(e)} · ${rest(e)} · ${source(e)}` };
    });

/** Whole lines on each page, with a few of what runs for longer beside the others. */
function pagesOf(kind: Kind): string[][] {
  const all = [...kind.dated.map((l) => ({ ...l, regular: false })), ...kind.regular.map((l) => ({ ...l, regular: true }))];
  const long = [...kind.long];
  const pages: string[][] = [];
  do {
    const mine = long.splice(0, all.length ? LONG_LINES : LINES);
    let [room, size] = [LINES - mine.length, mine.reduce((n, l) => n + l.text.length, 0)];
    const lines: string[] = [];
    let heading = "";
    while (all.length && room > 0 && (size < CHARACTERS || !lines.length)) {
      const { day, text, regular } = all.shift()!;
      const now = regular ? `Regular sessions at Helsinki's playgrounds and Vantaa's parishes, ${kind.regular.length} in all` : sayLongDay(day);
      if (now !== heading) lines.push(...(regular && lines.length ? [""] : []), (heading = now));
      lines.push(`- ${regular ? `${sayDay(day)} ` : ""}${text}`);
      size += text.length;
      room--;
    }
    if (mine.length) lines.push(...(lines.length ? [""] : []), `Running for longer, ${mine.length} of ${kind.long.length}, those that end first at the top. The place's opening hours decide the days, and a show's days are on its page.`, ...mine.map((l) => `- ${l.text}`));
    pages.push(lines.length ? [...lines, ""] : []);
  } while (all.length || long.length);
  return pages;
}

function newsOf(name: VenueName, { posts, missing }: News, { today, first, lasts, most, characters }: { today: Day; first: Day; lasts: number; most: number; characters: number }): string {
  const day = (at: number): string => {
    const it = dateOf(at);
    const [week, n, month] = sayDay(it).split(" ");
    return daysBetween(it, today) < 60 ? `${week} ${n} ${month}` : `${n} ${month} ${it.slice(0, 4)}`;
  };
  const when = (d: When): string => `${sayDay(d.day)}${daysBetween(today, d.day) > 300 ? ` ${d.day.slice(0, 4)}` : ""}${d.lastDay ? ` until ${sayDay(d.lastDay)}` : ""}${d.time ? ` ${d.time}${d.until ? `–${d.until}` : ""}` : ""}${d.times ? ` ${quote(d.times, 60)}` : ""}`;
  const line = (p: Post): string => {
    const ahead = p.dates?.filter((d) => (d.lastDay ?? d.day) >= today) ?? [];
    return `- ${[`${p.changed ? "changed " : ""}${day(p.at)}`, cut(p.title, NAME), ahead.length && `on ${ahead.slice(0, 4).map(when).join(", ")}${ahead.length > 4 ? ` and ${count(ahead.length - 4, "more day")}` : ""}`, p.text && quote(p.text, characters), p.link, p.id].filter(Boolean).join(" · ")}`;
  };
  const alive = posts.filter((p) => !p.dates?.length || p.dates.some((d) => (d.lastDay ?? d.day) >= today));
  const recent = alive.filter((p) => dateOf(p.at) >= first);
  const more = recent.length - most;
  const newest = alive[0] ?? posts[0]!;
  return [
    recent.length ? `${name}${newest.dates ? ", its events with their dates" : ""}:` : `${name}: none in the last ${lasts === 1 ? "day" : `${lasts} days`}. Its newest:`,
    ...(recent.length ? recent.slice(0, most) : [newest]).map(line),
    more > 0 && `(${more} more${most < 12 ? `: ask for ${name} alone` : ""})`,
    missing.length > 0 && missing.join(" "),
  ]
    .filter(Boolean)
    .join("\n");
}
