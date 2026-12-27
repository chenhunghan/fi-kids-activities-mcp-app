/** Days in Finland, from the server's own clock: nights, ends of months and years, and both changes of the clocks. */
import { expect, test } from "vitest";
import { addDays, clock, dateOf, type Days, daysAsked, holidayOn, sayDay, sayLongDay, weekday } from "../src/when.ts";

const at = (iso: string) => Date.parse(iso);
/** A Friday morning */
const FRIDAY = at("2026-12-25T10:21:00+02:00");
const days = (asked: Parameters<typeof daysAsked>[0], now = FRIDAY) => {
  const { from, to }: Days = daysAsked(asked, now);
  return `${from} ${to}`;
};
const refusal = (asked: Parameters<typeof daysAsked>[0], now = FRIDAY): string => {
  try {
    return expect.unreachable(days(asked, now));
  } catch (err) {
    return (err as Error).message;
  }
};

test("a day is Finland's, also when it's another one in London", () => {
  expect(dateOf(at("2026-12-26T21:59:00Z"))).toBe("2026-12-26");
  expect(dateOf(at("2026-12-26T22:00:00Z"))).toBe("2026-12-27");
  expect(dateOf(at("2027-07-01T21:00:00Z"))).toBe("2027-07-02");
  expect(clock(at("2026-12-26T22:05:00Z"))).toBe("00:05");
  expect(clock(at("2027-07-01T09:00:00Z"))).toBe("12:00");
});

test("counting days goes over months, years, 29 February and the changes of the clocks", () => {
  expect([addDays("2026-12-31", 1), addDays("2027-03-01", -1), addDays("2028-02-28", 1), addDays("2027-03-27", 2), addDays("2027-10-30", 2)]).toEqual(["2027-01-01", "2027-02-28", "2028-02-29", "2027-03-29", "2027-11-01"]);
  expect(["2026-12-25", "2026-12-28", "2027-01-03"].map(weekday)).toEqual([4, 0, 6]);
  expect([sayDay("2026-12-26"), sayLongDay("2026-12-26")]).toEqual(["Sat 26 Dec", "Saturday 26 December"]);
});

test("the weekend is the coming one, and on its own days what's left of it", () => {
  expect(days({})).toBe("2026-12-26 2026-12-27");
  expect(days({ when: "weekend" }, at("2026-12-21T00:30:00+02:00"))).toBe("2026-12-26 2026-12-27");
  expect(days({ when: "weekend" }, at("2026-12-26T09:00:00+02:00"))).toBe("2026-12-26 2026-12-27");
  expect(days({ when: "weekend" }, at("2026-12-27T00:30:00+02:00"))).toBe("2026-12-27 2026-12-27");
  // Still Sunday in Finland's winter at 23:30, and Monday an hour later
  expect(days({}, at("2026-12-27T23:30:00+02:00"))).toBe("2026-12-27 2026-12-27");
  expect(days({}, at("2026-12-28T00:30:00+02:00"))).toBe("2027-01-02 2027-01-03");
  // The nights when the clocks change
  expect(days({}, at("2027-03-28T03:30:00+03:00"))).toBe("2027-03-28 2027-03-28");
  for (const twice of ["+03:00", "+02:00"]) expect(days({}, at(`2027-10-31T03:30:00${twice}`))).toBe("2027-10-31 2027-10-31");
});

test("today, tomorrow and next week", () => {
  expect(days({ when: "today" })).toBe("2026-12-25 2026-12-25");
  expect(days({ when: "tomorrow" }, at("2026-12-31T23:30:00+02:00"))).toBe("2027-01-01 2027-01-01");
  expect(days({ when: "next_week" })).toBe("2026-12-28 2027-01-03");
  expect(days({ when: "next_week" }, at("2026-12-28T00:30:00+02:00"))).toBe("2027-01-04 2027-01-10");
  expect(days({ when: "next_week" }, at("2027-01-03T23:30:00+02:00"))).toBe("2027-01-04 2027-01-10");
});

test("dates: one alone is that day, the past is cut off, and 31 days are the most", () => {
  expect(days({ from: "2027-01-05" })).toBe("2027-01-05 2027-01-05");
  expect(days({ to: "2027-01-05" })).toBe("2026-12-25 2027-01-05");
  expect(days({ from: "2026-12-20", to: "2026-12-26" })).toBe("2026-12-25 2026-12-26");
  expect(days({ from: "2027-01-01", to: "2027-01-31" })).toBe("2027-01-01 2027-01-31");
  // Not given, as assistants say it
  expect(days({ when: "", from: "", to: null })).toBe("2026-12-26 2026-12-27");
  // Dates win over a word
  expect(days({ when: "weekend", from: "2027-01-05" })).toBe("2027-01-05 2027-01-05");
});

test("days that aren't clear are refused with what today is", () => {
  expect(refusal({ from: "2027-01-01", to: "2027-02-01" })).toMatch(/at most 31 days/);
  expect(refusal({ from: "2027-01-05", to: "2027-01-04" })).toMatch(/ends before it starts/);
  expect(refusal({ from: "2026-12-01", to: "2026-12-24" })).toMatch(/over already.*Today is Friday 25 December 2026/);
  expect(refusal({ from: "2027-02-30" })).toMatch(/"2027-02-30" isn't a day/);
  expect(refusal({ from: "26.12." })).toMatch(/2026-12-26/);
});

test("Finland's public holidays, and the days before them", () => {
  // From the almanac. The last two are the rule's own exceptions
  const EASTER = ["2026-04-05", "2027-03-28", "2028-04-16", "2029-04-01", "2030-04-21", "2031-04-13", "2032-03-28", "2033-04-17", "2035-03-25", "2038-04-25", "2049-04-18", "2076-04-19"];
  for (const day of EASTER) expect([-3, -2, -1, 0, 1, 2].map((n) => holidayOn(addDays(day, n)))).toEqual(["the day before Good Friday", "Good Friday", "the day before Easter Sunday", "Easter Sunday", "Easter Monday", undefined]);
  const all = (year: number) => Array.from({ length: 366 }, (_, i) => addDays(`${year}-01-01`, i)).filter((d) => d.startsWith(String(year)) && holidayOn(d) && !holidayOn(d)!.startsWith("the day before")).map((d) => `${d.slice(5)} ${holidayOn(d)}`);
  expect(all(2027)).toEqual(["01-01 New Year's Day", "01-06 Epiphany", "03-26 Good Friday", "03-28 Easter Sunday", "03-29 Easter Monday", "05-01 May Day", "05-06 Ascension Day", "05-16 Whit Sunday", "06-26 Midsummer Day", "11-06 All Saints' Day", "12-06 Independence Day", "12-25 Christmas Day", "12-26 Boxing Day"]);
  expect(all(2026).filter((d) => /Mids|Saints/.test(d))).toEqual(["06-20 Midsummer Day", "10-31 All Saints' Day"]);
  expect(["2026-12-31", "2027-01-05", "2027-04-30", "2027-06-25", "2027-12-24", "2027-12-27"].map(holidayOn)).toEqual(["the day before New Year's Day", "the day before Epiphany", "the day before May Day", "the day before Midsummer Day", "the day before Christmas Day", undefined]);
});
