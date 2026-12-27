/** Theatres and a circus whose shows are read from the page of their programme: days as the page marks them, and times where it has them. */
import { plain } from "../text.ts";
import { addDays, type Day, dateOf, isDay, weekday } from "../when.ts";
import { type Event, sayTimes, type Words } from "./events.ts";
import { type Gate, HOUR } from "./gate.ts";
import { eventOf, hoursIn, idOf, LIMITS, linkIn, pageReader, partsAt, type Source, spanIn, textIn } from "./page.ts";
import type { Reader } from "./reader.ts";
import { Tell } from "../tell.ts";

type Read = { events: Event[]; odd: number; rows: number };
/** Each part of a page as an event, or as "left out" when it isn't for children, or as undefined when it can't be read */
const readAll = (rows: string[], one: (row: string) => Event[] | "left out" | undefined): Read => {
  const read = rows.map(one);
  return { events: read.flatMap((r) => (Array.isArray(r) ? r : [])), odd: read.filter((r) => r === undefined).length, rows: rows.length };
};

export const KAPSAKKI: Source = { id: "kapsakki", name: "Musiikkiteatteri Kapsäkki", credit: "Kapsäkki", most: 12, cities: ["Helsinki"], marked: "children's show (Lastenesitys)" };
/** The list has days, and a show's own page the times, the prices and the age: that's read for kids_event */
export const kapsakkiReader = (gate: Gate): Reader =>
  pageReader(
    gate,
    KAPSAKKI,
    "https://kapsakki.fi/ohjelmisto-liput/",
    (body) =>
      readAll(partsAt(body, /<div class="block-artists__item"/), (row) => {
        const [name, days, link] = [textIn(row, "span", 'class="hyphen"'), spanIn(textIn(row, "div", 'class="artist-dates"')), linkIn(row, "https://kapsakki.fi")];
        if (!name || !days || !link) return undefined;
        const marked = /<span>\s*Lastenesitys\s*<\/span>/.test(row);
        const short = textIn(row, "div", 'class="description"');
        if (!marked && !/koko perhe|lapsille|lasten/i.test(short)) return "left out";
        return [eventOf({ id: idOf(KAPSAKKI, link), name: { fi: name }, short: { fi: short }, place: KAPSAKKI.name, city: "Helsinki", link, ...days, why: marked ? "keyword" : "words" })];
      }),
    async (event, details) => {
      try {
        const { body } = await gate.keep(KAPSAKKI, `page ${event.id}`, () => gate.ask(KAPSAKKI, event.link!, LIMITS), () => 6 * HOUR);
        const shows = partsAt(body, /<div class="block-events__item"/).flatMap((row) => {
          const [day, time] = [...textIn(row, "div", 'class="date"').matchAll(/\d\d?\.\d\d?\.\d{4}|\d\d?[.:]\d\d(?!\d|\.)/g)].map(([t]) => t);
          const [on, at] = [spanIn(day ?? ""), hoursIn(time ?? "")];
          return on ? [{ ...on, ...at }] : [];
        });
        const fields = [...body.matchAll(/(?:<span class="field-label">([^<]*)<\/span>\s*)?(?:-->\s*)?<span class="field-value">([\s\S]*?)<\/span>/g)].map(([, label = "", value]) => ({ label: plain(label), value: plain(value!) }));
        const prices = fields.filter((f) => /^liput/i.test(f.label) && !/ikäsuositus/i.test(f.value)).map((f) => ({ price: f.value }));
        const least = Number(/ikäsuositus\D{0,3}(\d\d?)\s*\+/i.exec(fields.map((f) => f.value).join("; "))?.[1] ?? 0);
        return { ...details, when: shows.length ? shows.map(({ day, time }) => sayTimes({ day, ...(time && { time }) })) : details.when, prices, paid: prices.length > 0, ...(least > 0 && { ages: { least } }) };
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        return { ...details, when: [`${details.when.join("; ")} (the show's own page has the times: ${err.message})`] };
      }
    },
  );
export const CIRKO: Source = { id: "cirko", name: "Cirko", credit: "Cirko", most: 12, alike: true, cities: ["Helsinki"], marked: "a series for the whole family (CirkOtus)" };
/** What the page gives of a day */
interface Mark {
  d: string;
  m: string;
  y?: string | undefined;
  /** Monday is 0 */
  week?: number;
  time?: string;
  until?: string;
}
/** A show stays on the page for so many days after its last one, and is there at most so long before it */
const [JUST_BEEN, AHEAD] = [60, 400];
const WEEK = ["ma", "ti", "ke", "to", "pe", "la", "su"];

/** The days of shows in the order of the page, when the first of them is in or after a year. The page is in the order of first days, and each show in that of its own. */
function chain(shows: Mark[][], year: number): Day[][] | undefined {
  let first = `${year}-01-01`;
  const all: Day[][] = [];
  for (const marks of shows) {
    let after = first;
    const days: Day[] = [];
    for (const { d, m, y, week } of marks) {
      const [its] = [0, 1].map((n) => `${Number(after.slice(0, 4)) + n}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`).filter((day) => isDay(day) && day >= after);
      if (!its || (y && !its.startsWith(y)) || (week !== undefined && weekday(its) !== week)) return undefined;
      days.push((after = its));
    }
    first = days[0]!;
    all.push(days);
  }
  return all;
}
/** The days of each show. Undefined when the year isn't clear: when no year fits the order, or when all that's there may just be over, or be a year away */
function daysOf(shows: Mark[][], today: Day): Day[][] | undefined {
  const [from, to] = [addDays(today, -JUST_BEEN), addDays(today, AHEAD)];
  const possible = [-1, 0, 1].flatMap((n) => {
    const days = chain(shows, Number(today.slice(0, 4)) + n);
    return days?.every((d) => d.at(-1)! >= from && d.at(-1)! <= to) ? [days] : [];
  });
  const [first] = possible;
  return possible.length === 1 || first?.flat().some((d) => d >= today) ? first : undefined;
}

export const cirkoReader = (gate: Gate): Reader =>
  pageReader(gate, CIRKO, "https://cirko.fi/ohjelmisto/", (body, now) => {
    const rows = partsAt(body, /<a\b[^>]*class="list-item"/).map((row) => ({
      name: textIn(row, "h2"),
      link: linkIn(row, "https://cirko.fi"),
      family: /<span class="cats">[^<]*CirkOtus/.test(row),
      marks: [...row.matchAll(/<span class="date">\s*(?:(ma|ti|ke|to|pe|la|su)\w*\.?\s+)?(\d\d?)\.(\d\d?)\.(\d{4})?\s*<\/span>(?:\s*<span class="time">([^<]*)<\/span>)?/gi)].map(([, week, d, m, y, clock]): Mark => ({ d: d!, m: m!, y, ...(week && { week: WEEK.indexOf(week.toLowerCase()) }), ...hoursIn(clock ?? "") })),
    }));
    const good = rows.filter((r) => r.name && r.link && r.marks.length);
    const days = daysOf(good.map((r) => r.marks), dateOf(now));
    const unclear = days ? 0 : good.filter((r) => r.family).length;
    return {
      events: good.flatMap(({ name, link, family, marks }, i) => (family ? (days?.[i] ?? []) : []).map((day, n) => eventOf({ id: idOf(CIRKO, link!), name: { fi: name }, place: "Cirko", city: "Helsinki", link: link!, day, time: marks[n]!.time, until: marks[n]!.until, series: true }))),
      odd: rows.length - good.length,
      rows: rows.length,
      missing: unclear ? [`${unclear} of Cirko's shows ${unclear === 1 ? "is" : "are"} left out: its page gives days without a year, and it isn't clear which year is meant.`] : [],
    };
  });

export const HURJARUUTH: Source = { id: "hurjaruuth", name: "Tanssiteatteri Hurjaruuth", credit: "Hurjaruuth", most: 12, alike: true, cities: ["Helsinki"], marked: "a dance theatre for children" };
export const hurjaruuthReader = (gate: Gate): Reader =>
  pageReader(gate, HURJARUUTH, "https://hurjaruuth.fi/ohjelmisto/", (body) =>
    readAll(partsAt(body, /<article\b[^>]*\bshow-card\b/), (whole) => {
      // After the last one come the shows that are over
      const row = whole.split("</article>")[0]!;
      const [name, link] = [textIn(row, "h3"), linkIn(row.slice(row.search(/<h3\b/)), "https://hurjaruuth.fi")];
      if (!name || !link) return undefined;
      const days = textIn(row, "p", "font-heading");
      // A show to order has no days
      if (!days) return "left out";
      const [span, info] = [spanIn(days), (label: string): string => plain(new RegExp(`${label}:\\s*</span>([\\s\\S]*?)</p>`).exec(row)?.[1] ?? "")];
      if (!span) return undefined;
      const least = Number(/(\d\d?)\s*-?\s*v\.?\s*alkaen/i.exec(info("Ikäsuositus"))?.[1] ?? 0);
      if (least >= 18) return "left out";
      return [eventOf({ id: idOf(HURJARUUTH, link), name: { fi: name }, short: { fi: textIn(row, "p", 'class="excerpt"') }, place: info("Paikka") || HURJARUUTH.name, city: "Helsinki", link, ...span, ...(least > 0 && { ages: { least } }) })];
    }),
  );

export const SVENSKA: Source = { id: "svenskateatern", name: "Svenska Teatern", credit: "Svenska Teatern", most: 12, alike: true, cities: ["Helsinki"] };
const BARN = /(?<!\p{L})barn(?!lös)|familj|(?<!\d)1?\d[ -]åringar/iu;
export const svenskaReader = (gate: Gate): Reader =>
  pageReader(gate, SVENSKA, "https://svenskateatern.fi/repertoar/", (body) =>
    readAll(partsAt(body, /<div class="card show-card"/), (row) => {
      const [name, days, link] = [textIn(row, "h3"), spanIn(textIn(row, "span", 'class="date-range"')), linkIn(row, "https://svenskateatern.fi")];
      if (!name || !days || !link) return undefined;
      const short: Words = { sv: textIn(row, "div", 'class="excerpt"') };
      if (!BARN.test(`${name} ${short.sv}`)) return "left out";
      const stage = textIn(row, "span", 'class="venue"');
      return [eventOf({ id: idOf(SVENSKA, link), name: { sv: name }, short, place: ["Svenska Teatern", stage].filter(Boolean).join(", "), city: "Helsinki", link, ...days, why: "words" })];
    }),
  );

export const NETTICKET: Source = { id: "netticket", name: "NetTicket", credit: "NetTicket", most: 12, alike: true, cities: ["Vantaa"], marked: "for children (NetTicket)" };
/** Its list for children is of the whole country and names no town: these are in Vantaa */
const IN_VANTAA = /^Teatteri Vantaa$/i;
export const netticketReader = (gate: Gate): Reader =>
  pageReader(gate, NETTICKET, "https://www.netticket.fi/lapset", (body) =>
    readAll(partsAt(body, /<li data-id="\d+"/), (row) => {
      const [name, days, place] = [textIn(row, "a", 'class="event-name"'), spanIn(textIn(row, "p", 'class="event-date"')), textIn(row, "p", 'class="event-organizer"')];
      const link = linkIn(row, "https://www.netticket.fi");
      if (!name || !days || !link) return undefined;
      if (!IN_VANTAA.test(place)) return "left out";
      return [eventOf({ id: idOf(NETTICKET, link), name: { fi: name }, place, city: "Vantaa", link, ...days })];
    }),
  );
