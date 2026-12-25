/** kids_hobbies: courses by their season, and never that there's room. */
import { expect, test } from "vitest";
import { addDays } from "../src/when.ts";
import { ESPOO, HELSINKI } from "./emulator/hosts.ts";
import { eventIn } from "./emulator/samples.ts";
import { program } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";
const lines = (text: string): string[] => text.split("\n").filter((l) => l.startsWith("- "));

test("those that haven't begun come first, then the running ones, then Espoo's, each a season", async () => {
  const at = await program(FRIDAY);
  const text = await at.answers.hobbies({});
  expect(lines(text)).toEqual([
    "- Keksitty sirkuskoulu ke · Mallikirjasto, Helsinki · 95 € · ages 7–9 · begins Wed 13 Jan 16:30, until Wed 5 May 2027 · sign-up from Mon 4 Jan · harrastushaku:1",
    "- Sählykerho · Leikkipuisto Esimerkki, Helsinki · free · ages 10–12 · since Fri 28 Aug 2026 15:00, until Tue 25 May 2027 · sign-up ended Thu 17 Sep 2026 · harrastushaku:2",
    "- Pianotunnit · Museo Kuvitelma, Espoo · price not given · since Thu 17 Sep 2026, until Wed 5 May 2027 · espooevents:lesson",
  ]);
  expect(text).toContain("Found 3, 1 of them not begun yet. Whether there's room isn't known");
  expect(text).toContain("https://harrastukset.vantaa.fi");
  // Only the days are sent, and they're asked for once
  await at.answers.hobbies({ age: 8, area: "Kallio", words: "sirkus" });
  expect(at.hosts.asked.sort()).toEqual(["espoo", "helsinki"]);
  expect(await at.answers.event({ id: "harrastushaku:1" })).toContain("Keksitty sirkuskoulu ke");
});

test("a course of one day is told apart, and comes last", async () => {
  const at = await program(FRIDAY);
  const course = (name: string, day: string, more: object) => at.hosts.cities.helsinki.push(eventIn("helsinki", { name, day, ...more, more: { type_id: "Course" } }));
  course("Maatilapäivä", "2026-12-29", { from: "10:30", to: "15:00" });
  course("Kerho ilman loppua", "2027-01-02", { from: "10:00", to: null });
  course("Yötalli", "2026-12-30", { from: "18:00", to: "09:00", lastDay: "2026-12-31" });
  const text = await at.answers.hobbies({ area: "Helsinki" });
  expect(text).toContain("Found 4, 3 of them not begun yet, and 1 that lasts a single day");
  expect(lines(text).map((l) => /^- (.*?) ·/.exec(l)![1])).toEqual(["Yötalli", "Kerho ilman loppua", "Keksitty sirkuskoulu ke", "Sählykerho", "Maatilapäivä"]);
  expect(lines(text).at(-1)).toContain("· one day, Tue 29 Dec 10:30 ·");
  // Nothing but single days
  const only = await at.answers.hobbies({ words: "maatila" });
  expect(only).toContain("Found 1 that lasts a single day. Whether");
  expect(only).not.toContain("whole season");
  // Without any, nothing is said of them
  expect(await at.answers.hobbies({ words: "sirkus" })).not.toContain("single day");
});

test("a day that's over is gone, and Espoo's sessions aren't called a season", async () => {
  const at = await program(FRIDAY);
  for (const [name, from, to] of [["Aamupaja", "08:00", "09:00"], ["Iltapaja", "17:00", "18:00"]] as const) at.hosts.cities.helsinki.push(eventIn("helsinki", { name, day: "2026-12-25", from, to, more: { type_id: "Course" } }));
  at.hosts.cities.espoo.push(eventIn("espoo", { name: "Nassupaja", day: "2026-12-29", from: "10:00", to: "12:00", hobby: true }));
  const text = await at.answers.hobbies({ words: "paja" });
  expect(lines(text).map((l) => /^- (.*?) ·/.exec(l)![1])).toEqual(["Nassupaja", "Iltapaja"]);
  expect(text).toContain('A line is a whole season, unless it says "sessions" or "one day" (those come last).');
  expect(await at.answers.hobbies({ words: "sirkus" })).toContain("A line is a whole season. Its weekday");
});

test("by age, district, words, price and first day", async () => {
  const at = await program(FRIDAY);
  const names = async (asked: object) => lines(await at.answers.hobbies(asked)).map((l) => /^- (\S+)/.exec(l)![1]);
  expect(await names({ age: 8 })).toEqual(["Keksitty", "Pianotunnit"]);
  expect(await names({ area: "Kallio", age: "", words: "", freeOnly: null, startsFrom: "" })).toEqual(["Keksitty"]);
  expect(await names({ freeOnly: true })).toEqual(["Sählykerho"]);
  expect(await names({ words: "SIRKUS koulu" })).toEqual(["Keksitty"]);
  expect(await names({ area: "Espoo" })).toEqual(["Pianotunnit"]);
  expect(await names({ area: "Helsinki", startsFrom: "2027-01-01" })).toEqual(["Keksitty"]);
  expect(await at.answers.hobbies({ words: "miekkailu" })).toContain("Nothing in the data for this. Try without");
  await expect(at.answers.hobbies({ area: "Vantaa" })).rejects.toThrow("Vantaa's hobbies aren't covered");
  await expect(at.answers.hobbies({ startsFrom: "spring" })).rejects.toThrow('"spring" isn\'t a day');
});

test("ages that only the name has count too", async () => {
  const at = await program(FRIDAY);
  for (const name of ["Uimakoulu 5–6-vuotiaat [ke klo 18:15 - 18:45]", "Kerho (7–10-v.)", "Jumppa 6-9 -vuotiaat", "Kerho 2026-2027", "Kisa 3.-6. lk"]) at.hosts.cities.helsinki.push(eventIn("helsinki", { name, day: "2027-01-13", from: "18:15", lastDay: "2027-04-28", more: { type_id: "Course" } }));
  const found = lines(await at.answers.hobbies({ age: 8, startsFrom: "2027-01-13", area: "Helsinki" }));
  expect(found.map((l) => [/^- (.*?) ·/.exec(l)![1], /ages (\S+)/.exec(l)?.[1]])).toEqual([["Jumppa 6-9 -vuotiaat", "6–9"], ["Keksitty sirkuskoulu ke", "7–9"], ["Kerho (7–10-v.)", "7–10"], ["Kerho 2026-2027", undefined], ["Kisa 3.-6. lk", undefined]]);
});

test("Espoo's sessions of one course are one line", async () => {
  const at = await program(FRIDAY);
  for (const n of [0, 2, 4, 7]) at.hosts.cities.espoo.push(eventIn("espoo", { name: "Nassujumppa", day: addDays("2026-12-28", n), from: "17:00", to: "17:45", hobby: true, series: "espooevents:gym" }));
  expect(lines(await at.answers.hobbies({ area: "Espoo", words: "jumppa" }))).toEqual([expect.stringMatching(/sessions Mon 28 Dec 17:00–17:45, Wed 30 Dec 17:00–17:45, Fri 1 Jan 17:00–17:45 and 1 more · espooevents:/)]);
});

test("a city that fails is named, a later page that fails too, and answers that aren't courses are a failure", async () => {
  const at = await program(FRIDAY);
  at.hosts.instead = (h) => (h.host === ESPOO ? { status: 500 } : undefined);
  const text = await at.answers.hobbies({});
  expect(text).toContain("NOT ALL: Espoo's event service answered with an error (500)");
  expect(lines(text)).toHaveLength(2);
  await expect(at.answers.hobbies({ area: "Espoo" })).rejects.toThrow("Nothing could be looked up");

  const second = await program(FRIDAY);
  // It leaves out what it doesn't know, and would then give its events
  second.hosts.instead = (h) => (h.host === HELSINKI ? second.hosts.usual({ ...h, path: h.path.replace("event_type=Course&", "") }) : undefined);
  await expect(second.answers.hobbies({ area: "Helsinki" })).rejects.toThrow("doesn't understand");

  const third = await program(FRIDAY);
  for (let i = 0; i < 150; i++) third.hosts.cities.helsinki.push(eventIn("helsinki", { name: `Kerho ${i}`, day: addDays("2027-01-01", i % 30), lastDay: "2027-05-01", more: { type_id: "Course" } }));
  third.hosts.instead = (h) => (h.path.includes("page=2") ? { status: 500 } : undefined);
  const cut = await third.answers.hobbies({ area: "Helsinki" });
  expect(cut).toContain("NOT ALL: Only 100 of 153 courses were read");
  expect(cut).toMatch(/Page 1 of \d+/);
  expect(cut.length).toBeLessThan(5_000);
});

test("a price in an offer's own text counts, and one course that can't be read doesn't spoil the others", async () => {
  const at = await program(FRIDAY);
  const course = (id: string, offers: unknown[]) => eventIn("helsinki", { id, name: `Kurssi ${id}`, day: "2027-01-10", from: "10:00", to: "11:00", lastDay: "2027-04-10", more: { type_id: "Course", offers } });
  at.hosts.cities.helsinki.push(course("harrastushaku:21", [{ is_free: true, price: null, description: { fi: "Materiaalimaksu 25 €" } }]), course("harrastushaku:22", [null]), eventIn("helsinki", { name: "Paikaton", day: "2027-01-10", place: null, more: { type_id: "Course" } }));
  const text = await at.answers.hobbies({ area: "Helsinki" });
  expect(lines(text).find((l) => l.includes("harrastushaku:21"))).toContain("free, but its text names a price");
  expect(text).toContain("NOT ALL: 1 of Helsinki's courses couldn't be read.");
  expect(text).toContain("Left out: 1 whose place isn't given.");
  expect(text).toContain("Keksitty sirkuskoulu");
});
