/** kids_places: near a district's own point, with hours that are certain or quoted. */
import { describe, expect, test } from "vitest";
import { linesFor } from "../src/data/nearby.ts";
import { points } from "../src/points.ts";
import { HAUKI } from "./emulator/hosts.ts";
import { program } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";

test("the nearest of each kind, with the hours of the day", async () => {
  const at = await program(FRIDAY);
  const text = await at.answers.places({ area: "kallio" });
  expect(text.split("\n")).toEqual([
    "Near Kallio, Helsinki, with the hours of Friday 25 December 2026. Distances are straight lines from the middle of the district.",
    "",
    "Playgrounds with staff (ask for playground to get the others):",
    "- 300 m · Leikkipuisto Esimerkki (with staff) · Keksitynkatu 1 · 09:00–17:00 · https://paikat.example/1",
    "",
    "Libraries:",
    "- 400 m · Mallikirjasto · Keksitynkatu 2 · 08:00–10:00 (self service), 10:00–18:00 · https://paikat.example/2",
    "- 1.8 km · Toinen kirjasto · Keksitynkatu 3 · closed · https://paikat.example/3",
    "",
    "Swimming halls and pools:",
    '- 1.3 km · Keksitty uimahalli · Keksitynkatu 4 · hours in its own words: "Joulu: 24.12.2026 - 26.12.2026 suljettu" · https://paikat.example/4',
    "",
    "Outdoor rinks:",
    '- 700 m · Mallikenttä / Luistelukenttä · Keksitynkatu 6 · hours not given · Thu 24 Dec: "Freezing started" · https://paikat.example/6',
    "- 900 m · Vanha kenttä · Keksitynkatu 7 · hours not given · https://palvelukartta.hel.fi/en/unit/7",
    "",
    "Youth centres:",
    "- 2.5 km · Nuorisotalo Kuvitelma · Keksitynkatu 10 · hours not given · https://paikat.example/10",
    "",
    "In the data no sledding hill within 5.0 km.",
    expect.stringMatching(/^A rink or hill needs frost.* Data: Service Map of .*CC BY 4\.0, and Helsinki's opening hours service, read 10:21\.$/),
  ]);
  // The point of the district, and nothing that was written
  expect(at.hosts.heard.map((h) => h.host)).toEqual(["api.hel.fi", HAUKI]);
  expect(at.hosts.heard[0]!.path).toMatch(/lat=60\.182&lon=24\.962&/);
  expect(at.hosts.heard.map((h) => h.path).join()).not.toMatch(/kallio/i);
  await at.answers.places({ area: "Kallio, Helsinki", kind: "", day: "" });
  expect(at.hosts.heard).toHaveLength(2);
});

test("one kind has more of them and from further away, and paddling pools only in summer", async () => {
  const at = await program(FRIDAY);
  expect(await at.answers.places({ area: "Tapiola, Espoo", kind: "playground" })).toMatch(/Near Tapiola, Espoo.*\n\nPlaygrounds:\n- 100 m · Pieni leikkipaikka · .*\n- 300 m · Leikkipuisto Esimerkki \(with staff\)/);
  expect(await at.answers.places({ area: "Korso", kind: "sledding_hill" })).toContain("- 8.0 km · Pulkkamäki");
  expect(await at.answers.places({ area: "Kallio", kind: "pool" })).not.toContain("Kahluuallas");
  const summer = await program("2026-07-01T10:00:00+03:00");
  expect(await summer.answers.places({ area: "Kallio", kind: "pool" })).toContain("Kahluuallas");
});

test("only a district is taken: a city, an address, another town and a wrong day are refused before anything is sent", async () => {
  const at = await program(FRIDAY);
  const no = (asked: object, why: string) => expect(at.answers.places(asked)).rejects.toThrow(why);
  await no({ area: "" }, "Near which district?");
  await no({ area: "Esbo" }, "Espoo is too large");
  await no({ area: "Hämeentie 1, Helsinki" }, "No address is needed");
  await no({ area: "Hervanta, Tampere" }, "isn't a district this server knows");
  await no({ area: "Kallio, Espoo" }, "isn't a district");
  await no({ area: "Töölö" }, "Did you mean Etu-Töölö, Taka-Töölö?");
  await no({ area: "Kallio", day: "2026-12-24" }, "isn't a day from today");
  await no({ area: "Kallio", day: "2027-06-01" }, "60 days ahead");
  expect(at.hosts.heard).toEqual([]);
});

test("a failure of either is named, and an answer about something else is one", async () => {
  const at = await program(FRIDAY);
  at.hosts.instead = (h) => (h.host === HAUKI ? { status: 503 } : undefined);
  const text = await at.answers.places({ area: "Kallio" });
  expect(text).toContain("NOT ALL: Helsinki's opening hours service answered with an error (503)");
  expect(text).toContain('Mallikirjasto · Keksitynkatu 2 · hours in its own words: "ma-pe 8-20"');
  expect(text).not.toContain("and Helsinki's opening hours service,");
  for (const body of ["<html>", '{"count":0}', '{"count":2,"results":[]}', JSON.stringify({ count: 1, results: [{ id: 1, name: { fi: "Koirapuisto" }, services: [317], distance: 5 }] }), JSON.stringify({ count: 1, results: [{ id: 1, name: { fi: "Kaukana" }, services: [813], distance: 90_000 }] })]) {
    const other = await program(FRIDAY);
    other.hosts.instead = () => ({ body });
    await expect(other.answers.places({ area: "Kallio" })).rejects.toThrow("The cities' Service Map answered with something this server doesn't understand");
  }
});

test("a place's own text is seldom about a public holiday, and that's said", async () => {
  const at = await program(FRIDAY);
  // Only this one's own text is left when the service has nothing on that day
  at.hosts.units.find((u) => u.id === 2)!.open = [];
  const said = async (day: string, kind: "library" | "youth_centre" = "library") => /[^.\n]* a public holiday[^.\n]*\./.exec(await at.answers.places({ area: "Kallio", kind, day }))?.[0].trim();
  expect(await said("2027-01-06")).toBe("Wednesday 6 January is Epiphany, a public holiday, and hours in a place's own words can be those of a usual day.");
  expect(await said("2027-01-05")).toBe("Tuesday 5 January is the day before Epiphany, a public holiday, and hours in a place's own words can be those of a usual day.");
  expect(await said("2027-01-07")).toBeUndefined();
  // Without such a text there's nothing to doubt, and the service has each day's own hours
  expect(await said("2027-01-06", "youth_centre")).toBeUndefined();
  at.hosts.units.find((u) => u.id === 2)!.open = [["10:00:00", "14:00:00", "open"]];
  at.clock.at += 3_600_000;
  expect(await said("2027-01-06")).toBeUndefined();
});

test("of a text with holidays, what's about the day", () => {
  const lines = ["– ma-to 8-20", "– pe 8-18", "Joulu: 23.12.2026 - 26.12.2026 suljettu", "Aatto: 31.12.2026 - 8.00-16.00"];
  expect(linesFor(lines, "2026-12-26").lines).toEqual([lines[2]]);
  expect(linesFor(lines, "2026-12-31").lines).toEqual([lines[3]]);
  expect(linesFor(lines, "2026-12-28").lines).toEqual(lines.slice(0, 2));
  const english = ["– Mon-Fri 9.00-20.00", "Boxing Day: Dec. 26, 2026 closed", "May Day: May 1, 2027 closed", "Christmas: Dec. 23, 2026 - Dec. 25, 2026 closed"];
  expect(["2026-12-24", "2026-12-26", "2027-05-01", "2026-12-28"].map((day) => linesFor(english, day).lines)).toEqual([[english[3]], [english[1]], [english[2]], [english[0]]]);
  // A season's hours are in the lines after it
  const season = ["Winter 1.9.2026 - 31.5.2027:", "– Mon-Fri 9-17", "Joulu: 24.12.2026 suljettu"];
  expect(linesFor(season, "2027-01-04").lines).toEqual(season.slice(0, 2));
  expect(linesFor(season, "2026-12-24").lines).toEqual([season[2]]);
});

test("every district has a point in the region, and every name is there once", () => {
  const all = points();
  expect(all.length).toBeGreaterThan(300);
  expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
  for (const p of all) {
    expect(Number(p.lat), p.name).toBeGreaterThan(60.1);
    expect(Number(p.lat), p.name).toBeLessThan(60.41);
    expect(Number(p.lon), p.name).toBeGreaterThan(24.5);
    expect(Number(p.lon), p.name).toBeLessThan(25.26);
  }
});

describe("hours that can't be read for certain", () => {
  const read = (lines: string[], day: string) => {
    const { lines: said, sure } = linesFor(lines, day);
    return [said.join("; "), sure];
  };
  test("a season's lines go with its heading", () => {
    const summer = ["Kesä 1.6.2026 - 31.8.2026:", "– ma-pe 9-16"];
    const winter = ["Talvi 1.9.2026 - 31.5.2027:", "– ma-pe 10-20"];
    expect(read([...summer, ...winter], "2026-12-28")).toEqual([winter.join("; "), true]);
    expect(read(["Keskiviikkoisin koululla (7.9.2023-30.4.2024)", "7. luokkalaiset klo 17-21"], "2026-12-28")).toEqual(["", true]);
    expect(read(["ma-pe 8-20", "Kesä 1.6.–31.8.2026", "ma-pe 9-16"], "2026-12-28")).toEqual(["ma-pe 8-20", true]);
    // A holiday within a season doesn't end it
    expect(read([...winter, "24.12.2026 suljettu", "– la 11-15"], "2026-12-28")).toEqual([[...winter, "– la 11-15"].join("; "), true]);
    expect(read(["24.12.2026:", "10-14", ...winter], "2026-12-24")).toEqual(["24.12.2026:; 10-14", true]);
  });
  test("a span in short, and in every way it's written", () => {
    for (const span of ["24.-26.12.2026", "24.12.-26.12.2026", "24.12.2026–26.12.2026", "Dec. 24, 2026 - Dec. 26, 2026"]) {
      expect(read(["– ma-su 8-20", `${span} suljettu`], "2026-12-24"), span).toEqual([`${span} suljettu`, true]);
      expect(read(["– ma-su 8-20", `${span} suljettu`], "2026-12-27"), span).toEqual(["– ma-su 8-20", true]);
    }
  });
  test("other dates: the whole text, and that it isn't clear", () => {
    for (const odd of ["24.12.2026, 25.12.2026 ja 6.1.2027 suljettu", "24.12.2026 ja 6.1.2027 suljettu", "ti 6.1. suljettu", "28.12-30.12 klo 14-16", "24. joulukuuta suljettu", "Closed on Jan 6", "1.1.2027 alkaen suljettu", "Suljettu 31.1.2027 asti", "Closed until Jan. 31, 2027", "31.2.2027 suljettu"]) expect(read(["– ma-su 8-20", odd], "2027-01-06"), odd).toEqual([`– ma-su 8-20; ${odd}`, false]);
    // Lines after a season that has ended, or after a holiday, that may be of all year
    const late = ["Kesä 1.6.–31.8.2026: ma-pe 9-16", "la-su 10-14"];
    expect(read(late, "2026-12-28")).toEqual([late.join("; "), false]);
    const holiday = ["24.12.2026:", "10-14", "ma-su 8-20"];
    expect(read(holiday, "2026-12-28")).toEqual([holiday.join("; "), false]);
    const next = ["Kesä 1.6.–31.8.2026:", "ma-pe 9-16", "Muulloin:", "ma-su 10-14"];
    expect(read(next, "2026-12-28")).toEqual([next.join("; "), false]);
    // A line about just this day is clear all the same
    expect(read(["– ma-su 8-20", "ti 6.1. suljettu", "24.12.2026 suljettu"], "2026-12-24")).toEqual(["24.12.2026 suljettu", true]);
    // Times aren't dates
    expect(read(["ma-pe klo 8.30-9.00.", "Uinti päättyy klo 20.30. Halli suljetaan 21.00."], "2026-12-28")[1]).toBe(true);
  });
  test("in an answer", async () => {
    const at = await program(FRIDAY);
    const text = (id: number, fi: string) => at.hosts.units.find((u) => u.id === id)!.connections.push({ section_type: "OPENING_HOURS", name: { fi }, www: null });
    text(6, "– ma-su 8-20\nke 6.1. suljettu");
    text(7, "Kesä 1.6.2026 - 31.8.2026:\n– ma-pe 9-16");
    const said = await at.answers.places({ area: "Kallio", kind: "rink" });
    expect(said).toContain('hours in its own words, not clear for this day: "– ma-su 8-20; ke 6.1. suljettu"');
    expect(said).toMatch(/Vanha kenttä .* its text has hours only for other times/);
  });
});
