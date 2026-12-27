/**
 * The news of museums and other places that publish them for programs. A post is
 * told as a post: this program never says that one is an event, and reads no
 * dates out of its text. Only HAM and Amos Rex give their events' dates as data.
 */
import { Tell } from "../tell.ts";
import { cut, plain, quote } from "../text.ts";
import { type Day, isDay, withYear } from "../when.ts";
import { type Event, isAbout, sayTimes, saysOff } from "./events.ts";
import { AWAY, type Gate, HOUR, type Service } from "./gate.ts";
import { overOf } from "./page.ts";
import type { Reader } from "./reader.ts";
import type { Answer } from "./send.ts";

export const VENUES = ["HAM", "Amos Rex", "Heureka", "Korkeasaari", "Ateneum", "Kiasma"] as const;
export type VenueName = (typeof VENUES)[number];

type Kind = "events" | "atom" | "rss";
interface Venue extends Service {
  kind: Kind;
  site: string;
  /** Its feed, or its list of events */
  path: string;
}
const venue = (name: VenueName, kind: Kind, site: string, path: string): Venue => ({ id: name.toLowerCase().replace(" ", ""), name, most: kind === "events" ? 24 : 12, alike: true, kind, site, path });
export const SERVICES: Record<VenueName, Venue> = {
  HAM: venue("HAM", "events", "https://www.hamhelsinki.fi", "/wp-json/wp/v2/events?per_page=100&lang=fi&_fields=id,link,title,excerpt,acf,lang,modified"),
  "Amos Rex": venue("Amos Rex", "events", "https://amosrex.fi", "/wp-json/wp/v2/events?per_page=50&lang=fi&_fields=id,link,title,content,acf,lang,modified"),
  Heureka: venue("Heureka", "atom", "https://www.heureka.fi", "/blogs/ajankohtaista.atom"),
  Korkeasaari: venue("Korkeasaari", "rss", "https://korkeasaari.fi", "/feed/"),
  // Their robots.txt closes the sites to programs. The feed is published for them, and nothing else is read there
  Ateneum: venue("Ateneum", "rss", "https://ateneum.fi", "/feed/"),
  Kiasma: venue("Kiasma", "rss", "https://kiasma.fi", "/feed/"),
};
/** Those whose events have dates as data */
export const WITH_DATES = ["HAM", "Amos Rex"] as const satisfies VenueName[];

export const MOST_TEXT = 300;
const LIMITS = { ms: 10_000, bytes: 3_000_000 };
/** Pages of a list of events. In December 2026 each had two */
const MOST_PAGES = 4;

export interface When {
  day: Day;
  time?: string;
  until?: string;
  lastDay?: Day;
  /** Its times as the venue writes them */
  times?: string;
}
export interface Post {
  /** For kids_event, when it has dates */
  id?: string;
  title: string;
  text: string;
  link: string;
  at: number;
  /** Whether `at` is when it was changed, not published */
  changed: boolean;
  dates?: When[];
  /** Its words are about children */
  children: boolean;
}
export interface News {
  at: number;
  posts: Post[];
  /** What's missing in it, for the person */
  missing: string[];
  /** Something failed on the way: not to be kept for long */
  broken: boolean;
}

type Raw = Record<string, unknown>;
type Lacks = Pick<News, "missing" | "broken">;

export class Venues {
  private gate: Gate;
  constructor(gate: Gate) {
    this.gate = gate;
  }

  /** Its posts, the newest first. Throws a Tell when it gives none. */
  news = (name: VenueName): Promise<News> => {
    const it = SERVICES[name];
    return this.gate.keep(
      it,
      `news ${it.id}`,
      async () => {
        const at = this.gate.now();
        const lacks: Lacks = { missing: [], broken: false };
        const posts = await { events: this.events, atom: this.feed, rss: this.feed }[it.kind](it, lacks);
        // Every one of them has always had some: nothing means that it's written in another way now
        if (!posts.length) throw this.gate.failed(it, "answered with something this server doesn't understand");
        return { at, posts: posts.toSorted((a, b) => b.at - a.at), ...lacks };
      },
      ({ broken }) => (broken ? AWAY : 6 * HOUR),
    );
  };

  private feed = async (it: Venue, lacks: Lacks): Promise<Post[]> => {
    const { body } = await this.gate.ask(it, it.site + it.path, LIMITS);
    const [tag, date, text] = it.kind === "atom" ? ["entry", "published", "summary"] : ["item", "pubDate", "description"];
    const rows = [...body.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]!);
    const posts = rows.flatMap((row): Post[] => {
      const title = plain(inside(row, "title"));
      const link = onSite(it, it.kind === "atom" ? (/<link\b[^>]*\brel="alternate"[^>]*\bhref="([^"]+)"/.exec(row)?.[1] ?? "") : inside(row, "link").trim());
      const at = Date.parse(inside(row, date!).trim());
      if (!title || !link || Number.isNaN(at)) return [];
      const said = plain(withoutEnding(inside(row, text!)));
      return [{ title, link, at, changed: false, text: cut(said, MOST_TEXT), children: isAbout({ fi: title }, { fi: said }) }];
    });
    unread(it, rows.length - posts.length, lacks);
    return posts;
  };

  private events = async (it: Venue, lacks: Lacks): Promise<Post[]> => {
    const rows: Raw[] = [];
    for (let page = 1; page <= MOST_PAGES; page++) {
      let answer: Answer;
      try {
        answer = await this.gate.ask(it, `${it.site}${it.path}${page > 1 ? `&page=${page}` : ""}`, LIMITS);
      } catch (err) {
        if (page === 1 || !(err instanceof Tell)) throw err;
        lacks.broken = true;
        lacks.missing.push(`Only the newest ${rows.length} of ${it.name}'s events were read: ${err.message}`);
        break;
      }
      let part: unknown;
      try {
        part = JSON.parse(answer.body);
      } catch {
        // Said below
      }
      if (!Array.isArray(part)) throw this.gate.failed(it, "answered with something this server doesn't understand");
      rows.push(...(part as Raw[]));
      const all = Number(answer.headers["x-wp-total"] ?? Number.NaN);
      if (rows.length >= all || part.length === 0) break;
      if (Number.isNaN(all) || page === MOST_PAGES) {
        lacks.missing.push(`Maybe not all of ${it.name}'s events are here: the newest ${rows.length} were read.`);
        break;
      }
    }
    // In case it doesn't know the language that was asked for
    const wanted = rows.filter((r) => r?.["lang"] === undefined || r["lang"] === "fi");
    const posts = wanted.flatMap((row) => eventPost(it, row) ?? []);
    unread(it, wanted.length - posts.length, lacks);
    return posts;
  };
}

/** Its events with dates, as kids_find wants them: those that say in their words that they're for children */
export function venueReader(venues: Venues, name: (typeof WITH_DATES)[number]): Reader {
  const { id } = SERVICES[name];
  return {
    prefixes: [id],
    cities: ["Helsinki"],
    districts: false,
    credit: `${name}'s own site`,
    own: name,
    hours: 6,
    async find() {
      const { at, posts, missing, broken } = await venues.news(name);
      const events = posts.flatMap((post) =>
        (post.children ? (post.dates ?? []) : []).map(
          (when): Event => ({
            id: post.id!,
            name: { fi: post.title },
            short: { fi: [when.times, post.text].filter(Boolean).join(". ") },
            place: name,
            placeId: id,
            city: "Helsinki",
            areas: ["helsinki"],
            lastDay: when.day,
            ...when,
            ...(when.until && { over: overOf(when.lastDay ?? when.day, when.until, when.lastDay ? undefined : when.time)! }),
            series: (post.dates ?? []).length > 1,
            free: false,
            prices: [],
            paid: false,
            why: "words",
            link: post.link,
            ...(saysOff({ fi: post.title }) && { out: "off" as const }),
          }),
        ),
      );
      return { at, events, missing, broken };
    },
    async one(wanted) {
      const { at, posts } = await venues.news(name);
      const post = posts.find((p) => p.id === wanted);
      if (!post) return undefined;
      const when = (post.dates ?? []).map((d) => (d.times ? `${withYear(d.day)}, ${quote(d.times, 60)}` : sayTimes(d)));
      return { at, details: { name: { fi: post.title }, off: saysOff({ fi: post.title }), when, series: false, where: `${name}, Helsinki`, prices: [], free: false, paid: false, about: post.text, link: post.link } };
    },
  };
}

/** A tag's content, without the wrapping that keeps HTML in it */
const inside = (row: string, tag: string): string => (new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(row)?.[1] ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

/** "The post … appeared first on …", which every post has */
const withoutEnding = (html: string): string => html.replace(/<p>(?:(?!<p>)[\s\S])*(?:appeared first on|julkaistu sivustolla)[\s\S]*$/, "").replace(/<a class="read-more"[\s\S]*?<\/a>/g, "");

/** Only an address of its own site is passed on */
function onSite(it: Venue, link: string): string | undefined {
  const url = URL.parse(link.replaceAll("&amp;", "&"));
  return url?.origin === it.site && !/[\s"<>]/.test(url.href) ? url.href : undefined;
}
function unread(it: Venue, n: number, lacks: Lacks): void {
  if (n) lacks.missing.push(`${n} of ${it.name}'s posts couldn't be read.`);
}

/** "20270212" */
function dayOf(value: unknown): Day | undefined {
  const day = typeof value === "string" ? value.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3") : "";
  return isDay(day) ? day : undefined;
}
/** "17:00:00" */
const timeOf = (value: unknown): string | undefined => (typeof value === "string" ? /^([01]\d|2[0-3]):[0-5]\d/.exec(value)?.[0] : undefined);
/** "20.1.2027" */
function labelDay(value: unknown): Day | undefined {
  const [, d = "", m = "", y] = /^\s*(\d\d?)\.(\d\d?)\.(\d{4})\s*$/.exec(typeof value === "string" ? value : "") ?? [];
  const day = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isDay(day) ? day : undefined;
}

function datesOf(acf: Raw): When[] {
  const timed = (day: Day, from: unknown, to?: unknown): When => ({ day, ...(timeOf(from) && { time: timeOf(from)! }), ...(timeOf(from) && timeOf(to) && { until: timeOf(to)! }) });
  if (Array.isArray(acf["dates"])) return (acf["dates"] as (Raw | null)[]).flatMap((d) => (dayOf(d?.["date"]) ? [timed(dayOf(d!["date"])!, d!["time"])] : [])).toSorted((a, b) => a.day.localeCompare(b.day));
  const day = dayOf(acf["post_start_date"]);
  if (!day) return [];
  const last = dayOf(acf["post_end_date"]) ?? day;
  const one = timed(day, acf["post_start_time"], acf["post_end_time"]);
  if (last <= day) return [one];
  // One entry for several weeks has its days as labels. Other labels are languages, and then it isn't known on which days it is
  const schedule = Array.isArray(acf["schedule"]) ? (acf["schedule"] as (Raw | null)[]) : [];
  const days = schedule.map((s) => labelDay(s?.["schedule_label"]));
  if (days.length && days.every((d) => d !== undefined)) return days.map((d, i) => ({ day: d, times: cut(plain(String(schedule[i]!["schedule_times"] ?? "")), 60) })).toSorted((a, b) => a.day.localeCompare(b.day));
  return [{ ...one, lastDay: last }];
}

function eventPost(it: Venue, row: Raw): Post | undefined {
  const rendered = (name: string): string => {
    const value = (row?.[name] as Raw | undefined)?.["rendered"];
    return typeof value === "string" ? plain(value) : "";
  };
  const title = rendered("title");
  const link = typeof row?.["link"] === "string" ? onSite(it, row["link"]) : undefined;
  const id = row?.["id"];
  // WordPress gives it without a zone. A post's day is all that's shown of it
  const at = Date.parse(`${String(row?.["modified"])}Z`);
  if (!title || !link || typeof id !== "number" || Number.isNaN(at)) return undefined;
  const whole = rendered("excerpt") || rendered("content");
  // The page's text starts with its title once more
  const text = whole.startsWith(title) ? whole.slice(title.length).trim() : whole;
  return { id: `${it.id}:${id}`, title, link, at, changed: true, text: cut(text, MOST_TEXT), dates: datesOf((row["acf"] ?? {}) as Raw), children: isAbout({ fi: title }, { fi: whole }) };
}
