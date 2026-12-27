/** Small museums whose own pages have the events' days, and what Museot.fi doesn't: the times, or workshops that it lacks. */
import type { Event } from "./events.ts";
import type { Gate } from "./gate.ts";
import { allHoursIn, eventOf, idOf, isForFamilies, linkIn, pageReader, partsAt, type Source, spanIn, textIn } from "./page.ts";
import type { Reader } from "./reader.ts";
import { plain } from "../text.ts";
import { type Day, isDay } from "../when.ts";

type Read = { events: Event[]; odd: number; rows: number };

export const MERKKI: Source = { id: "merkki", name: "The media museum Merkki", credit: "Merkki", most: 12, alike: true, cities: ["Helsinki"] };
export const merkkiReader = (gate: Gate): Reader =>
  pageReader(gate, MERKKI, "https://merkkiin.fi/tapahtumat/", (body): Read => {
    const all: Read = { events: [], odd: 0, rows: 0 };
    for (const row of partsAt(body, /<div id="post-\d+"/)) {
      all.rows++;
      const [name, when, link] = [textIn(row, "h2"), textIn(row, "span", 'class="event-date"'), linkIn(row, "https://merkkiin.fi")];
      const [span, short] = [spanIn(when), textIn(row.slice(Math.max(0, row.indexOf("entry-excerpt"))), "p")];
      if (!name || !span || !link) all.odd++;
      else if (isForFamilies(name, short)) {
        const hours = allHoursIn(when.replace(/^.*?\d{4}/, ""));
        all.events.push(...(hours.length ? hours : [{}]).map((at) => eventOf({ id: idOf(MERKKI, link), name: { fi: name }, short: { fi: short }, place: "Median museo ja arkisto Merkki", city: "Helsinki", link, ...span, ...at, why: "words" })));
      }
    }
    return all;
  });

export const ILMAILU: Source = { id: "ilmailumuseo", name: "The Aviation Museum", credit: "Aviation Museum", most: 12, alike: true, cities: ["Vantaa"] };
const ILMAILU_PAGE = "https://ilmailumuseo.fi/tulevat-tapahtumat/";
/** "2027-1-6T17-17-00-00": only the day in it is right */
const loose = (text: string): Day | undefined => {
  const [, y, m, d] = /^(\d{4})-(\d\d?)-(\d\d?)T/.exec(text) ?? [];
  const day = `${y}-${m?.padStart(2, "0")}-${d?.padStart(2, "0")}`;
  return isDay(day) ? day : undefined;
};
export const ilmailuReader = (gate: Gate): Reader =>
  pageReader(gate, ILMAILU, ILMAILU_PAGE, (body): Read => {
    const all: Read = { events: [], odd: 0, rows: 0 };
    // It isn't proper JSON: a comma too much, and line breaks within texts
    for (const [, row] of body.matchAll(/<script type="application\/ld\+json">\s*(\{[^<]*?"@type":\s*"Event"[\s\S]*?)<\/script>/g)) {
      all.rows++;
      const field = (name: string): string => plain((new RegExp(`"${name}":\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(row!)?.[1] ?? "").replace(/\\(["/\\])/g, "$1"));
      const [name, day, lastDay, text] = [field("name"), loose(field("startDate")), loose(field("endDate")), field("description")];
      if (!name || !day || !lastDay || lastDay < day) all.odd++;
      else if (isForFamilies(name, text)) all.events.push(eventOf({ id: idOf(ILMAILU, `${name} ${day}`), name: { fi: name }, short: { fi: text }, place: "Suomen Ilmailumuseo", city: "Vantaa", link: ILMAILU_PAGE, day, lastDay, why: "words" }));
    }
    return all;
  });

export const TEATTERI: Source = { id: "teatterimuseo", name: "The Theatre Museum", credit: "Theatre Museum", most: 12, alike: true, cities: ["Helsinki"] };
export const teatterimuseoReader = (gate: Gate): Reader =>
  pageReader(gate, TEATTERI, "https://teatterimuseo.fi/ajankohtaista/tapahtumat/", (body): Read => {
    const all: Read = { events: [], odd: 0, rows: 0 };
    for (const row of partsAt(body, /<a\b[^>]*class="card card-horizontal/)) {
      all.rows++;
      const [name, span, link, short] = [textIn(row, "h2", "card-title"), spanIn(textIn(row, "div", "card-badge")), linkIn(row, "https://teatterimuseo.fi"), textIn(row, "p", "card-text")];
      if (!name || !span || !link) all.odd++;
      else if (isForFamilies(name, short)) all.events.push(eventOf({ id: idOf(TEATTERI, link), name: { fi: name }, short: { fi: short }, place: "Teatterimuseo", city: "Helsinki", link, ...span, why: "words" }));
    }
    return all;
  });
