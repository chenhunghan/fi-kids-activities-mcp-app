/** The church in Vantaa: its events for children and families, most of them weekly clubs and baby cafés. */
import { Tell } from "../tell.ts";
import { addDays, dateOf, type Day, type Days, daysBetween, isDay, MOST_AHEAD, sayDay } from "../when.ts";
import type { Event } from "./events.ts";
import { AWAY, type Gate, HOUR } from "./gate.ts";
import { CHANGED, detailsFrom, eventOf, LIMITS, linkIn, idOf, partsAt, type Source, textIn, unread, within } from "./page.ts";
import type { Found, Reader } from "./reader.ts";
import { plain } from "../text.ts";

export const PARISH: Source = { id: "vantaasrk", name: "The church in Vantaa", credit: "the church in Vantaa", most: 30, cities: ["Vantaa"], marked: "children and families with children (the church in Vantaa)" };
const SITE = "https://kirkkovantaalla.fi";
/** "Lapset ja lapsiperheet" */
const FAMILIES = "filter_pwd_events_target_group[]=1750";
/** Ten events each: three pages are about nine days */
const MOST_PAGES = 4;
const CLUB = /kerho|kahvila|olkkari|muskari|pyhäkoulu|perhepäivä|vauvatreffit/i;

/** Day, start and end, or day, start, day and end */
function timesIn(row: string): { day: Day; lastDay?: Day | undefined; time?: string | undefined; until?: string | undefined } | undefined {
  const marks = [...row.matchAll(/<time\b[^>]*\bdatetime="([^"]*)"/g)].map((m) => m[1]!);
  const [days, clocks] = [marks.filter(isDay), marks.filter((m) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m))];
  const [day, lastDay] = days;
  return day && days.length + clocks.length === marks.length && !(lastDay && lastDay < day) ? { day, lastDay, time: clocks[0], until: clocks[1] } : undefined;
}

function read(row: string): Event | undefined {
  const [name, link, times] = [textIn(row, "h2"), linkIn(row, SITE), timesIn(row)];
  if (!name || !link || !times) return undefined;
  const parish = textIn(row, "span", 'class="font-size--14"');
  const place = plain(/<span>([^<]*)<\/span>\s*<\/div>\s*(?:<\/header>|$)/.exec(row.split("</article>")[0]!)?.[1] ?? "") || parish || "place not given";
  // One of many has a number at the end of its address
  const series = /\/\d+\/$/.test(link);
  return eventOf({ id: `${idOf(PARISH, link)}-${times.day.replaceAll("-", "")}`, name: { fi: name }, short: { fi: textIn(row, "p", "post-excerpt") }, place, city: "Vantaa", link, ...times, series, regular: series || CLUB.test(name) });
}

export function parishReader(gate: Gate): Reader {
  const load = async (days: Days): Promise<Found> => {
    const at = gate.now();
    const events: Event[] = [];
    const missing: string[] = [];
    let [odd, broken] = [0, false];
    const upTo = (): string => {
      const last = events.at(-1)?.day;
      return last && last > days.from ? `only what's before ${sayDay(last)} is all here` : "ask for fewer days";
    };
    for (let page = 1; page <= MOST_PAGES; page++) {
      try {
        const { body } = await gate.ask(PARISH, `${SITE}/tapahtumahaku/${page > 1 ? `sivu/${page}/` : ""}?${FAMILIES}&filter_start_date=${days.from}&filter_end_date=${days.to}`, LIMITS);
        // Without this it didn't understand what was asked, and gives everything
        if (!/data-filters-active="true"/.test(body)) throw gate.failed(PARISH, CHANGED);
        const rows = partsAt(body, /<article\b[^>]*content-listing-pwd_event__article/);
        const found = rows.map(read);
        const good = found.filter((e) => e !== undefined);
        if (rows.length ? !good.length : page > 1 || !NONE.test(body)) throw gate.failed(PARISH, CHANGED);
        if (good.length && !within(good, { from: addDays(days.from, -1), to: addDays(days.to, 1) }).length) throw gate.failed(PARISH, "answered about other days than were asked for");
        odd += found.length - good.length;
        events.push(...good);
        if (!new RegExp(`/tapahtumahaku/sivu/${page + 1}/`).test(body)) break;
        if (page === MOST_PAGES) missing.push(`${PARISH.name} has more events on these ${daysBetween(days.from, days.to) + 1} days than were read: ${upTo()}.`);
      } catch (err) {
        if (page === 1 || !(err instanceof Tell)) throw err;
        broken = true;
        missing.push(`Not all events of the church in Vantaa were read (${upTo()}): ${err.message}`);
        break;
      }
    }
    return { at, events, missing: [...missing, ...unread(PARISH, odd)], broken };
  };
  const find = (days: Days): Promise<Found> => gate.keep(PARISH, `events ${PARISH.id} ${days.from} ${days.to}`, () => load(days), ({ broken }) => (broken ? AWAY : 6 * HOUR));
  return {
    prefixes: [PARISH.id],
    cities: PARISH.cities,
    districts: false,
    credit: `${PARISH.credit}'s own site`,
    own: PARISH.credit,
    hours: 6,
    find,
    // Its day is in the id: that day's list has it
    async one(id) {
      const day = /-(\d{4})(\d\d)(\d\d)$/.exec(id)?.slice(1).join("-") ?? "";
      // One further away was never in a list, so somebody made it up
      if (!isDay(day) || Math.abs(daysBetween(dateOf(gate.now()), day)) > MOST_AHEAD) return undefined;
      const { at, events } = await find({ from: day, to: day });
      const event = events.find((e) => e.id === id);
      return event && { at, details: detailsFrom(event, PARISH.marked) };
    },
  };
}
/** What the page says when there's nothing */
const NONE = /ei (?:hakutuloksia|tuloksia|tapahtumia|löytynyt)|ei löyt/i;
