/** Days and times in Finland. A day is a text such as "2026-12-26", so that it can't turn into another one somewhere else. */
import { Tell } from "./tell.ts";

const DAY = 86_400_000;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const FORMAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export type Day = string;
export interface Days {
  from: Day;
  to: Day;
}
export const MOST_DAYS = 31;
/** Nobody has a programme for later days, and a service may only say that it has an error */
export const MOST_AHEAD = 2 * 365;

const partsOf = (at: number): Record<string, string> => Object.fromEntries(FORMAT.formatToParts(at).map(({ type, value }) => [type, value]));

export function dateOf(at: number): Day {
  const p = partsOf(at);
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}
/** "15:04" */
export function clock(at: number): string {
  const p = partsOf(at);
  return `${p["hour"]}:${p["minute"]}`;
}

/** When a clock in Finland shows this time. In the hour that comes twice, the first one; undefined in the one that's left out. */
export function momentAt(day: Day, time: string): number | undefined {
  return ["+03:00", "+02:00"].map((zone) => Date.parse(`${day}T${time}:00${zone}`)).find((at) => dateOf(at) === day && clock(at) === time);
}

/** Days are counted without a place: every one of them has 24 hours here */
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);
const dayAt = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
export const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(utc(text)) && dayAt(utc(text)) === text;
export const addDays = (day: Day, n: number): Day => dayAt(utc(day) + n * DAY);
/** How many days from one to the other */
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to) - utc(from)) / DAY);
/** Monday is 0 */
export const weekday = (day: Day): number => (new Date(utc(day)).getUTCDay() + 6) % 7;

const split = (day: Day) => ({ name: WEEKDAYS[weekday(day)]!, n: Number(day.slice(8)), month: MONTHS[Number(day.slice(5, 7)) - 1]!, year: day.slice(0, 4) });
/** "Sat 26 Dec" */
export function sayDay(day: Day): string {
  const { name, n, month } = split(day);
  return `${name.slice(0, 3)} ${n} ${month.slice(0, 3)}`;
}
/** "Saturday 26 December" */
export function sayLongDay(day: Day): string {
  const { name, n, month } = split(day);
  return `${name} ${n} ${month}`;
}
export const withYear = (day: Day): string => `${sayLongDay(day)} ${day.slice(0, 4)}`;
/** "26 December 2026", or both ends */
export function saySpan({ from, to }: Days): string {
  if (from === to) return withYear(from);
  const [a, b] = [split(from), split(to)];
  return `${a.name} ${a.n}${a.month === b.month && a.year === b.year ? "" : ` ${a.month}`}${a.year === b.year ? "" : ` ${a.year}`} – ${withYear(to)}`;
}

/** The Gregorian calendar's own rule */
function easterOf(year: number): Day {
  const [a, b, c] = [year % 19, Math.trunc(year / 100), year % 100];
  const moon = (19 * a + b - Math.trunc(b / 4) - Math.trunc((b - Math.trunc((b + 8) / 25) + 1) / 3) + 15) % 30;
  const sunday = (32 + 2 * (b % 4) + 2 * Math.trunc(c / 4) - moon - (c % 4)) % 7;
  return addDays(`${year}-03-22`, moon + sunday - 7 * Math.trunc((a + 11 * moon + 22 * sunday) / 451));
}
const FIXED: Record<string, string> = { "01-01": "New Year's Day", "01-06": "Epiphany", "05-01": "May Day", "12-06": "Independence Day", "12-25": "Christmas Day", "12-26": "Boxing Day" };
/** So many days after Easter Sunday */
const WITH_EASTER: Record<number, string> = { [-2]: "Good Friday", 0: "Easter Sunday", 1: "Easter Monday", 39: "Ascension Day", 49: "Whit Sunday" };
const holiday = (day: Day): string | undefined => {
  const date = day.slice(5);
  const saturday = weekday(day) !== 5 ? undefined : date >= "06-20" && date <= "06-26" ? "Midsummer Day" : date >= "10-31" && date <= "11-06" ? "All Saints' Day" : undefined;
  return FIXED[date] ?? WITH_EASTER[daysBetween(easterOf(Number(day.slice(0, 4))), day)] ?? saturday;
};
/** A public holiday in Finland, or the day before one, when much closes early */
export function holidayOn(day: Day): string | undefined {
  const next = holiday(addDays(day, 1));
  return holiday(day) ?? (next && `the day before ${next}`);
}

export const WORDS = ["today", "tomorrow", "weekend", "next_week"] as const;
export interface AskedDays {
  when?: (typeof WORDS)[number] | "" | null | undefined;
  from?: string | null | undefined;
  to?: string | null | undefined;
}

/** The days that were asked for, worked out here: assistants often don't know today's date. */
export function daysAsked({ when, from, to }: AskedDays, now: number): Days {
  const today = dateOf(now);
  const no = (why: string): Tell => new Tell(`${why} Today is ${withYear(today)}.`);
  if (from || to) {
    for (const day of [from, to]) if (day && !isDay(day)) throw no(`"${day.slice(0, 20)}" isn't a day. Give it as year-month-day, such as ${addDays(today, 1)}.`);
    const first = from || today;
    const last = to || first;
    if (last < first) throw no("That time ends before it starts.");
    if (last < today) throw no("Those days are over already.");
    if (daysBetween(today, last) > MOST_AHEAD) throw no("Ask for days within two years.");
    const days = { from: first < today ? today : first, to: last };
    if (daysBetween(days.from, days.to) >= MOST_DAYS) throw no(`Ask for at most ${MOST_DAYS} days at a time.`);
    return days;
  }
  const monday = addDays(today, -weekday(today));
  switch (when || "weekend") {
    case "today":
      return { from: today, to: today };
    case "tomorrow":
      return { from: addDays(today, 1), to: addDays(today, 1) };
    case "next_week":
      return { from: addDays(monday, 7), to: addDays(monday, 13) };
    default:
      return { from: weekday(today) === 6 ? today : addDays(monday, 5), to: addDays(monday, 6) };
  }
}
