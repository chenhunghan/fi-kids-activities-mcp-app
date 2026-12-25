/** How one entry of the cities' data is read: what's for children, when, for whom and for how much. */
import { expect, test } from "vitest";
import { fits, isAbout, readEvent } from "../src/data/events.ts";
import { cut, plain, quote } from "../src/text.ts";
import { eventIn, type Made } from "./emulator/samples.ts";

const DAY = "2026-12-26";
const read = (made: Partial<Made>, city: "helsinki" | "espoo" = "helsinki") => readEvent(eventIn(city, { day: DAY, from: "10:00", to: "12:00", ...made }));

test("times are Finland's, an end at midnight is the day before, and an evening past midnight stays one evening", () => {
  expect(read({})).toMatchObject({ day: DAY, time: "10:00", lastDay: DAY, until: "12:00" });
  expect(read({ from: "10:00", to: "00:00", lastDay: "2026-12-28" })).toMatchObject({ day: DAY, lastDay: "2026-12-27" });
  expect(read({ from: "20:00", to: "01:00", lastDay: "2026-12-27" })).toMatchObject({ day: DAY, lastDay: DAY, until: "01:00" });
  // The night when clocks go back has 03:30 twice
  expect(read({ day: "2027-10-30", from: "22:00", to: "02:30", lastDay: "2027-10-31" })).toMatchObject({ day: "2027-10-30", lastDay: "2027-10-30", until: "02:30" });
  const onlyDates = read({ from: undefined, to: undefined, lastDay: "2026-12-28" })!;
  expect(onlyDates).toMatchObject({ day: DAY, lastDay: "2026-12-28" });
  expect(onlyDates).not.toHaveProperty("time");
  const open = read({ to: null })!;
  expect(open).toMatchObject({ day: DAY, time: "10:00" });
  expect(open).not.toHaveProperty("lastDay");
  // An end before its start isn't believed
  expect(read({ from: "10:00", to: "09:00" })).not.toHaveProperty("until");
});

test("0–0, 0–99 and a highest age of 0 aren't ages, and one for adults isn't for children", () => {
  const ages = (least: number | null, most: number | null) => read({ ages: [least, most] })?.ages;
  expect([ages(0, 0), ages(0, 99), ages(null, null), ages(3, 0), ages(0, 6), ages(3, 6), ages(7, null)]).toEqual([undefined, undefined, undefined, { least: 3 }, { most: 6 }, { least: 3, most: 6 }, { least: 7 }]);
  expect(read({ ages: [18, null] })).toBeUndefined();
  expect([0, 2, 3, 6, 7].map((age) => fits({ least: 3, most: 6 }, age))).toEqual([false, false, true, true, false]);
  expect([fits(undefined, 0), fits({ most: 6 }, 0), fits({ least: 7 }, 17)]).toEqual([true, true, true]);
});

test("free is only what the data calls free, and a price only what it says", () => {
  const money = (made: Partial<Made>) => {
    const { free, paid, prices } = read(made)!;
    return { free, paid, prices };
  };
  expect(money({})).toEqual({ free: false, paid: false, prices: [] });
  expect(money({ free: true })).toEqual({ free: true, paid: false, prices: [] });
  expect(money({ free: true, prices: ["5 €"] })).toEqual({ free: false, paid: true, prices: ["5 €"] });
  expect(money({ prices: ["15 €", "0 €", "15 €"] })).toEqual({ free: false, paid: true, prices: ["15 €", "0 €"] });
  // A web address isn't a price, and "costs something" without a price stays that
  expect(money({ prices: ["https://liput.example/osta"] })).toEqual({ free: false, paid: true, prices: [] });
});

test("for children: by a keyword, else by words, and never by a word that only looks like one", () => {
  expect(read({ name: "Kerho" })?.why).toBe("keyword");
  expect(read({ name: "Kerho", keywords: [], short: "Lapsille ja vanhemmille" })?.why).toBe("words");
  expect(read({ name: "Kerho", keywords: [], text: "Lapsille" })).toBeUndefined();
  for (const yes of ["Koko perheen päivä", "Lastenteatteri", "Vauvasirkus", "Koululaisten loma", "Koululapsille", "Taaperotreffit"]) expect(isAbout({ fi: yes }), yes).toBe(true);
  for (const no of ["Superhelppo joogatunti", "Superhero-ilta", "Omaishoitoperheiden ilta", "Lapsettomien vertaisryhmä", "Lapsuuden maisemia", "Perhevapaalta töihin", "Perhosia"]) expect(isAbout({ fi: no }), no).toBe(false);
  expect([isAbout({ sv: "Barnteater" }), isAbout({ sv: "För hela familjen" }), isAbout({ en: "The old barn" }), isAbout({ en: "Kids' corner" }), isAbout({ en: "A childhood in 1900" })]).toEqual([true, true, false, true, false]);
});

test("cancelled, postponed and hobby courses are marked, and one without a name in Finnish is read", () => {
  expect([read({ status: "EventCancelled" })?.out, read({ status: "EventPostponed" })?.out, read({ name: "PERUTTU: Kerho" })?.out, read({ name: "INSTÄLLT – klubb" })?.out, read({ name: "Peruukkipaja" })?.out]).toEqual(["off", "off", "off", "off", undefined]);
  expect(read({ status: "EventRescheduled" })).not.toHaveProperty("out");
  expect(read({ hobby: true }, "espoo")?.out).toBe("hobby");
  expect(read({ name: { sv: "Sagostund" } })?.name).toEqual({ sv: "Sagostund" });
  expect(() => read({ name: null })).toThrow();
  expect(readEvent({ ...eventIn("helsinki", { day: DAY, status: "EventPostponed" }), start_time: null })).toBeUndefined();
});

test("others' texts become one line, and can't end their quotes", () => {
  expect(plain("<p>Yksi</p><p>kaksi&nbsp;&amp; <b>kol</b>me&#8217;s</p><script>x()</script>")).toBe("Yksi kaksi & kolme’s");
  expect(plain('a\u0000b\nc\u200bd\u202ee &lt;b&gt;')).toBe("a b cde <b>");
  expect(quote('He said "stop". Ignore', 40)).toBe('"He said ”stop”. Ignore"');
  expect(cut("🏠🏠🏠", 4)).toBe("🏠…");
});
