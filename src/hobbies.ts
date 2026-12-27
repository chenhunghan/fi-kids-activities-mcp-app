/** kids_hobbies: courses for a season, and how they're said. */
import { areaAsked } from "./areas.ts";
import { type Course, type Courses, COURSES_KEPT } from "./data/courses.ts";
import { type Event, fits, original } from "./data/events.ts";
import { readerOf, type Sources } from "./data/readers.ts";
import { CHARACTERS, isIn, LINES, type Maybe, NAME, REASON, type SayRead, sayAges, sayPrice, unplaced, whyOf } from "./say.ts";
import { Tell } from "./tell.ts";
import { cut } from "./text.ts";
import { addDays, dateOf, type Day, daysBetween, isDay, sayDay, withYear } from "./when.ts";

export interface AskedHobbies {
  area?: Maybe<string>;
  age?: Maybe<number>;
  freeOnly?: Maybe<boolean>;
  words?: Maybe<string>;
  page?: Maybe<number>;
  /** Only what begins on this day or later */
  startsFrom?: Maybe<string>;
}
/** Espoo gives single sessions: these days show in which part of the week they are */
const ESPOO_DAYS = 13;
const MOST_AHEAD = 365;

interface Line {
  /** Not begun yet */
  later: boolean;
  /** Says when its next sessions are, not from when to when it goes on */
  sessions?: boolean;
  text: string;
}
/** Helsinki has these among its courses too, such as a farm's single days */
const isOneDay = (c: Course): boolean => c.last === c.first;

/** With its year, unless it's near: some sign-ups ended a year before their course begins */
const withDays = (day: Day, today: Day): string => `${sayDay(day)}${Math.abs(daysBetween(today, day)) < 60 ? "" : ` ${day.slice(0, 4)}`}`;
const has = (words: string[], ...texts: string[]): boolean => words.every((w) => texts.join(" ").toLowerCase().includes(w));

function lineOf(c: Course, from: Day, today: Day): Line {
  const later = c.first >= from;
  const signUp = c.closes && c.closes < today ? `sign-up ended ${withDays(c.closes, today)}` : c.opens && c.opens > today ? `sign-up from ${withDays(c.opens, today)}` : undefined;
  const when = isOneDay(c) ? `one day, ${withDays(c.first, today)}${c.time ? ` ${c.time}` : ""}` : `${later ? "begins" : "since"} ${withDays(c.first, today)}${c.time ? ` ${c.time}` : ""}${c.last ? `, until ${withDays(c.last, today)}` : ""}`;
  return { later, text: [cut(c.name, NAME), [...new Set([cut(c.place, 60), c.city])].filter(Boolean).join(", ") || "place not given", sayPrice(c), c.ages && `ages ${sayAges(c.ages)}`, when, signUp, c.id].filter(Boolean).join(" · ") };
}
/** One line for all sessions of a course that have the same name, place and ages */
function espooLines(events: Event[], from: Day): Line[] {
  const groups = new Map<string, Event[]>();
  for (const e of events.toSorted((a, b) => a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""))) {
    const key = JSON.stringify([original(e.name), e.place, e.ages]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].map((all) => {
    const e = all[0]!;
    const season = e.lastDay !== undefined && daysBetween(e.day, e.lastDay) > 1;
    const session = (s: Event): string => `${sayDay(s.day)}${s.time ? ` ${s.time}${s.until ? `–${s.until}` : ""}` : ""}`;
    const when = season ? `${e.day < from ? "since" : "begins"} ${withDays(e.day, from)}, until ${withDays(e.lastDay!, from)}` : `sessions ${all.slice(0, 3).map(session).join(", ")}${all.length > 3 ? ` and ${all.length - 3} more` : ""}`;
    return { later: false, sessions: !season, text: [cut(original(e.name)!, NAME), [cut(e.place, 60), e.city].filter(Boolean).join(", "), sayPrice(e), e.ages && `ages ${sayAges(e.ages)}`, when, e.id].filter(Boolean).join(" · ") };
  });
}

export async function hobbies({ courses: coursesFrom, readers }: Pick<Sources, "courses" | "readers">, asked: AskedHobbies, now: number, sayRead: SayRead): Promise<string> {
  const today = dateOf(now);
  const area = areaAsked(asked.area);
  if (area?.city === "Vantaa") throw new Tell("Vantaa's hobbies aren't covered: its search, https://harrastukset.vantaa.fi, isn't open to programs. This knows Helsinki's and Espoo's.");
  const startsFrom = asked.startsFrom || undefined;
  if (startsFrom && (!isDay(startsFrom) || daysBetween(today, startsFrom) > MOST_AHEAD)) throw new Tell(`"${startsFrom.slice(0, 20)}" isn't a day within a year. Give it as year-month-day. Today is ${withYear(today)}.`);
  const from = startsFrom && startsFrom > today ? startsFrom : today;
  const [inHelsinki, inEspoo] = [area?.city !== "Espoo", area?.city !== "Helsinki"];
  const espoo = readerOf(readers, "espooevents:");
  const [helsinki, espooFound] = await Promise.allSettled([inHelsinki ? coursesFrom(from) : undefined, inEspoo ? espoo.find({ from, to: addDays(from, ESPOO_DAYS) }) : undefined]);
  const missing: string[] = [];
  const [reads, hours]: [number[], number[]] = [[], []];
  let [courses, sessions]: [Course[], Event[]] = [[], []];
  if (helsinki.status === "rejected") missing.push(whyOf(helsinki.reason));
  else if (helsinki.value) {
    const it: Courses = helsinki.value;
    courses = it.courses;
    missing.push(...it.missing);
    reads.push(it.at);
    hours.push(COURSES_KEPT);
  }
  if (espooFound.status === "rejected") missing.push(whyOf(espooFound.reason));
  else if (espooFound.value) {
    sessions = espooFound.value.events.filter((e) => e.out === "hobby" && !(e.over !== undefined && e.over <= now));
    missing.push(...espooFound.value.missing);
    reads.push(espooFound.value.at);
    hours.push(espoo.hours);
  }
  if (!reads.length) throw new Tell(`Nothing could be looked up. ${missing.join(" ")}`);

  const age = asked.age === "" || asked.age == null ? undefined : asked.age;
  const words = (asked.words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = (e: { ages?: Course["ages"]; free: boolean }): boolean => (age === undefined || fits(e.ages, age)) && (!asked.freeOnly || e.free);
  const then = courses.filter((c) => (c.last ?? c.first) >= from && !(c.over !== undefined && c.over <= now) && (!startsFrom || c.first >= from));
  const left = unplaced(then, area);
  const mine = then.filter((c) => isIn(c, area) && wanted(c) && has(words, c.name, c.short, c.place)).toSorted((a, b) => Number(b.first >= from) - Number(a.first >= from) || (a.first >= from ? a.first.localeCompare(b.first) : b.first.localeCompare(a.first)) || a.name.localeCompare(b.name));
  const theirs = sessions.filter((e) => wanted(e) && has(words, ...Object.values(e.name), ...Object.values(e.short), e.place));
  const seasons = [...mine.filter((c) => !isOneDay(c)).map((c) => lineOf(c, from, today)), ...espooLines(theirs, from)];
  const days = mine.filter(isOneDay).map((c) => lineOf(c, from, today));
  const lines = [...seasons, ...days];
  const others = [seasons.some((l) => l.sessions) && '"sessions"', days.length > 0 && '"one day" (those come last)'].filter(Boolean).join(" or ");

  const pages = pagesOf(lines);
  const page = asked.page || 1;
  if (page > pages.length) throw new Tell(pages.length === 1 ? "There's only 1 page." : `There are only ${pages.length} pages.`);
  const later = seasons.filter((l) => l.later).length;
  const found = [(seasons.length > 0 || !days.length) && `${seasons.length}${later && later < seasons.length ? `, ${later} of them not begun yet` : ""}`, days.length > 0 && `${days.length} that last${days.length === 1 ? "s" : ""} a single day`].filter(Boolean).join(", and ");
  const where = area?.district ? `${area.district} in Helsinki` : (area?.city ?? "Helsinki and Espoo");
  return [
    `Hobbies and courses for children, ${startsFrom ? "beginning" : "running or beginning"} from ${withYear(from)}, ${where}. Found ${found}. Whether there's room isn't known: ask the organiser.`,
    missing.length > 0 && `NOT ALL: ${missing.map((m) => cut(m, REASON)).join(" ")}`,
    lines.length ? `${seasons.length ? `A line is a whole season${others && `, unless it says ${others}`}. Its weekday is in its name, or that of its first day. ` : ""}No ages on a line: the data gives none.` : `Nothing in the data for this.${age !== undefined || words.length || asked.freeOnly ? " Try without the age, the words or free only: words are looked for as they're written, and Finnish finds the most." : ""}`,
    "",
    ...pages[page - 1]!.map((l) => `- ${l.text}`),
    "",
    pages.length > 1 && `Page ${page} of ${pages.length}.`,
    [
      left.length > 0 && `Left out: ${left.join(", ")}.`,
      startsFrom && inEspoo && "Espoo's data has sessions, not when a course began: its lines are of all that go on then.",
      `Not covered: Vantaa (https://harrastukset.vantaa.fi), clubs that aren't in the cities' data.${inHelsinki ? " Helsinki's own search: https://harrastukset.hel.fi." : ""} kids_event has the details and sign-up of one.`,
      `Data: ${[inHelsinki && "City of Helsinki", inEspoo && "City of Espoo"].filter(Boolean).join(" and ")}, CC BY 4.0, ${sayRead(Math.min(...reads), Math.max(...hours))}.`,
    ]
      .filter(Boolean)
      .join(" "),
  ]
    .filter((l) => l !== false && l !== undefined)
    .join("\n");
}

function pagesOf(lines: Line[]): Line[][] {
  const pages: Line[][] = [[]];
  let size = 0;
  for (const l of lines) {
    if (pages.at(-1)!.length >= LINES || (size > 0 && size + l.text.length > CHARACTERS)) {
      pages.push([]);
      size = 0;
    }
    pages.at(-1)!.push(l);
    size += l.text.length;
  }
  return pages;
}
