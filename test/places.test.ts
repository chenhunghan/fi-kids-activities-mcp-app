/** The own pages of theatres, museums and a parish: what's read from each, and that a changed page is never "nothing on". */
import { describe, expect, test } from "vitest";
import { eventOf, hoursIn, spanIn } from "../src/data/page.ts";
import { addDays, momentAt } from "../src/when.ts";
import type { Heard } from "./emulator/hosts.ts";
import { PLACES, type Show } from "./emulator/places.ts";
import { eventIn } from "./emulator/samples.ts";
import { program } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";
const [SATURDAY, SUNDAY] = ["2026-12-26", "2026-12-27"];
const line = (text: string, part: string): string => text.split("\n").find((l) => l.startsWith("- ") && l.includes(part)) ?? "";
const idIn = (l: string): string => l.split(" · ").at(-1)!;

describe("Heureka's day programme", () => {
  const times = (saturday: string[], sunday = saturday) => ({ 5: saturday, 6: sunday });
  const withShows = async () => {
    const at = await program(FRIDAY);
    at.hosts.places.heureka = {
      shows: [
        { name: "Tähtien \"tarina\"", from: "2026-01-01", to: "2027-06-06", times: times(["12.00", "9.30"]) },
        { name: "Hiiret", from: "2026-01-01", to: "2026-12-31", times: times(["10.45"]) },
        // Its own days are over, and an exception brings it back
        { name: "Labra", from: "2026-11-01", to: "2026-11-30", times: times(["11.00"]) },
        { name: "Vanha", from: "2026-11-01", to: "2026-11-30", times: times(["16.00"]) },
        { name: "Yksityinen", from: "2026-01-01", to: "2027-12-31", times: {} },
      ],
      exceptions: [
        { name: "Joulukuu", shows: ["Tähtien \"tarina\"", "Hiiret"], from: "2026-12-01", to: "2026-12-31", times: times(["17.00"]) },
        { name: "Tapaninpäivä", shows: ["Tähtien \"tarina\""], from: SATURDAY, to: SATURDAY, times: times(["10.30", "12.45"]) },
        { name: "Hiirten tauko", shows: ["Hiiret"], from: SUNDAY, to: SUNDAY, times: {} },
        { name: "Labra auki", shows: ["Labra"], from: SATURDAY, to: SATURDAY, times: times(["11.00"]) },
      ],
      closed: ["2026-12-24", "2027-01-02"],
    };
    return at;
  };

  test("is one line for all days, with a day's own times by the page's rule for exceptions", async () => {
    const at = await withShows();
    const text = await at.answers.find({ area: "Vantaa" });
    const it = line(text, "Heurekan");
    expect(it).toMatch(/^- 10:30 Heurekan päivän ohjelma · Tiedekeskus Heureka, Vantaa · price not given · also Sun 27 17:00 · /);
    expect(it).toContain('"Sat 26 Dec: Tähtien ”tarina” 10:30, 12:45; Labra 11:00; Hiiret 17:00"');
    expect(text.match(/Heurekan päivän/g)).toHaveLength(1);
    const one = await at.answers.event({ id: "heurekaday:20261227" });
    expect(one).toContain("Tähtien ”tarina” 17:00");
    expect(one).not.toMatch(/Hiiret|Labra|01:11/);
    expect(one).toContain("Price: not given");
  });

  test("a closed day and a day without shows have none, and its page is only read once in six hours", async () => {
    const at = await withShows();
    expect(await at.answers.find({ area: "Vantaa", from: "2027-01-02" })).not.toContain("Heurekan");
    expect(await at.answers.find({ area: "Vantaa", from: "2027-01-04" })).not.toContain("Heurekan");
    expect(await at.answers.find({ area: "Vantaa", from: "2027-01-03" })).toContain("Heurekan");
    expect(at.hosts.asked.filter((a) => a === "heurekaday")).toHaveLength(1);
  });

  test("when the part of the page has another name, the whole page is read", async () => {
    const at = await withShows();
    at.hosts.instead = (h) => (h.path.includes("section_id") ? { status: 404 } : undefined);
    expect(await at.answers.find({ area: "Vantaa" })).toContain("Heurekan");
    expect(at.hosts.asked.filter((a) => a === "heurekaday")).toHaveLength(2);
  });

  test("a show or a change that can't be read is told, because the times can be wrong then", async () => {
    const at = await withShows();
    at.hosts.instead = (h) => (h.path.includes("section_id") ? { body: at.hosts.usual(h).body!.replace(`alkaa: "${SUNDAY}"`, 'alkaa: "huomenna"') } : undefined);
    expect(await at.answers.find({ area: "Vantaa" })).toContain("NOT ALL: 1 of Heureka's shows or changes couldn't be read, so its times may be wrong.");
  });
});

describe("theatres", () => {
  test("Sampo and Raatikko: each performance, one line for a show; nothing for adults or on tour elsewhere", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.sampo.push(
      { name: "Kani ja &#8211; pilvi", day: SATURDAY, from: "12:00", price: "15,00&euro; - 20,00&euro;", text: "Kaneja &amp; pilviä." },
      { name: "Työpaja: pilvi", day: SATURDAY, from: "10:00", to: "11:30", price: "Ilmainen - 20,00&euro;", place: "" },
      { name: "AikuistenSampo: Kreivitär", day: SATURDAY, from: "18:00" },
      { name: "Kiertue", day: SATURDAY, from: "13:00", city: "Pori" },
      { name: "Avoimet ovet", day: SATURDAY, from: "09:00", price: "Ilmainen" },
    );
    at.hosts.places.raatikko.push({ name: "Peikko 26.12.2026 klo 14", day: SATURDAY, from: "14:00", to: "15:00", price: "19,50&euro;" }, { name: "Peikko 27.12.2026 klo 10.30", day: SUNDAY, from: "10:30", to: "11:30", price: "19,50&euro;" });
    const text = await at.answers.find({});
    expect(line(text, "Kani ja")).toMatch(/^- 12:00 Kani ja – pilvi · Näyttämö, Helsinki · 15,00€ - 20,00€ · "Kaneja & pilviä." · https:\/\/nukketeatterisampo\.fi\/tapahtuma\/101\/ · sampo:101$/);
    expect(line(text, "Työpaja: pilvi")).toMatch(/^- 10:00–11:30 .* · Nukketeatteri Sampo, Helsinki · "Ilmainen - 20,00€" · /);
    expect(line(text, "Avoimet ovet")).toContain(" · free · ");
    expect(text).not.toMatch(/Kreivitär|Kiertue/);
    expect(line(text, "Peikko")).toMatch(/^- 14:00–15:00 Peikko · Näyttämö, Vantaa · 19,50€ · also Sun 27 10:30–11:30 · /);
    const one = await at.answers.event({ id: "raatikko:102" });
    expect(one).toContain("When: Sunday 27 December 2026, 10:30–11:30");
    expect(one).toContain('Price: "19,50€"');
    await expect(at.answers.event({ id: "raatikko:999" })).rejects.toThrow("There's no event raatikko:999");
  });

  test("Sampo and Raatikko: none on these days is none, more than two pages is told, and other JSON is a failure", async () => {
    const at = await program(FRIDAY);
    expect(await at.answers.find({})).not.toMatch(/NOT ALL|sampo:/);
    const said = await program(FRIDAY);
    said.hosts.instead = (h) => (h.host === "nukketeatterisampo.fi" ? { status: 404, body: '{"code":"event-archive-page-not-found","message":"x","data":{"status":404}}' } : undefined);
    expect(await said.answers.find({})).not.toContain("NOT ALL");
    said.clock.at += 7 * 3_600_000;
    said.hosts.instead = (h) => (h.host === "nukketeatterisampo.fi" ? { status: 404, body: '{"code":"rest_no_route","data":{"status":404}}' } : undefined);
    expect(await said.answers.find({})).toContain("NOT ALL: Nukketeatteri Sampo answered with something");
    const many = await program(FRIDAY);
    many.hosts.places.sampo = Array.from({ length: 120 }, (_, i): Show => ({ name: `Esitys ${i}`, day: SATURDAY, from: "10:00" }));
    expect(await many.answers.find({})).toContain("NOT ALL: Nukketeatteri Sampo has 120 performances on these days, and the first 100 were read.");
  });

  test("Kapsäkki: the list has the days, and a show's own page times, prices and age", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.kapsakki.push({ name: "Sorsa", days: "26.12.2026", text: "Lentäen.", from: "13:00", to: "15:00", price: "Peruslippu: 26€, Lastenlippu: 18€", age: "3+" }, { name: "Myrsky", days: "20.12.-3.1.2027", kind: "Musiikkiteatteri", text: "Koko perheen seikkailu." });
    const text = await at.answers.find({});
    expect(line(text, "Sorsa")).toMatch(/^- time not given Sorsa · Musiikkiteatteri Kapsäkki, Helsinki · price not given · "Lentäen\." · https:\/\/kapsakki\.fi\/ohjelma\/sorsa\/ · kapsakki:\w+$/);
    expect(line(text, "Myrsky")).toMatch(/^- until 3 Jan Myrsky\* · /);
    expect(text).not.toContain("Aikuisten ilta");
    const id = idIn(line(text, "Sorsa"));
    const one = await at.answers.event({ id });
    for (const part of ["When: Saturday 26 December 2026, 13:00; Saturday 26 December 2026, 15:00\n", 'Price: "Peruslippu: 26€, Lastenlippu: 18€"\n', "Ages: 3+\n"]) expect(one).toContain(part);
    const down = await program(FRIDAY);
    down.hosts.places.kapsakki = at.hosts.places.kapsakki;
    down.hosts.instead = (h) => (h.path.startsWith("/ohjelma/") ? { status: 500 } : undefined);
    expect(await down.answers.event({ id })).toMatch(/When: Saturday 26 December 2026, time not given \(the show's own page has the times: .*error \(500\)/);
  });

  test("Cirko: only the family series, and a day without a year is the next one; one that has just been isn't next year's", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.cirko.push({ name: "Ryhmä: Viuhka", day: SATURDAY, from: "12:30" }, { name: "Ryhmä: Viuhka", day: "2027-02-06", from: "15:00" }, { name: "Ryhmä: Mennyt", day: "2026-12-12", from: "12:30" });
    const text = await at.answers.find({});
    expect(line(text, "Viuhka")).toMatch(/^- 12:30 Ryhmä: Viuhka · Cirko, Helsinki · /);
    const one = await at.answers.event({ id: idIn(line(text, "Viuhka")) });
    expect(one).toContain("When: Saturday 26 December 2026, 12:30; Saturday 6 February 2027, 15:00\n");
    expect(await at.answers.find({ from: "2027-12-12" })).not.toContain("Mennyt");
    expect(await at.answers.find({ from: "2027-02-06" })).toContain("Viuhka");
  });

  test("Hurjaruuth: first and last day and the age; neither shows to order nor those that are over", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.hurjaruuth.push({ name: "Kide", days: "9.12.2026-24.1.2027", age: "Kaikenikäisille (3-v. alkaen)", place: "Tanssin talo" }, { name: "Tilausesitys", age: "3-v. alkaen" });
    at.hosts.cities.helsinki.push(eventIn("helsinki", { id: "helsinki:kide", name: "Sirkus Kide", day: "2026-12-09", lastDay: "2027-01-24", more: { location: { id: "test:9", name: { fi: "Tanssin talo, Iso sali" }, address_locality: { fi: "Helsinki" } } } }));
    const text = await at.answers.find({});
    expect(line(text, "Jan Kide ·")).toMatch(/^- until 24 Jan Kide · Tanssin talo, Helsinki · price not given · ages 3\+ · /);
    expect(text).not.toMatch(/Tilausesitys|Mennyt/);
    expect(await at.answers.find({ age: 2 })).not.toContain("Tanssin talo, Helsinki");
    // The city's own entry of the same name wins
    at.hosts.cities.helsinki[at.hosts.cities.helsinki.length - 1]!.name = { fi: "Kide" };
    at.clock.at += 2 * 3_600_000;
    expect((await at.answers.find({})).match(/ Kide · /g)).toHaveLength(1);
  });

  test("Svenska Teatern: what says that it's for children, with its Swedish name; NetTicket: only what's in Vantaa", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.svenska.push({ name: "Plommon", days: "26.11.2026 &#8211; 20.3.2027", text: "Ett äventyr för hela familjen!" }, { name: "Småspöken", days: "26.12.2026", text: "För 1-2 åringar." }, { name: "Barnlös", days: "26.12.2026", text: "För 80 åringar." });
    at.hosts.places.netticket.push({ name: "Lukukettu!", days: "26.12.2026", place: "Teatteri Vantaa" }, { name: "Murre", days: "26.12.2026", place: "Muu teatteri" });
    const text = await at.answers.find({});
    expect(line(text, "Plommon")).toMatch(/^- until 20 Mar Plommon\* · Svenska Teatern, Stora scenen, Helsinki · /);
    expect(line(text, "Småspöken")).toContain('"För 1-2 åringar."');
    expect(line(text, "Lukukettu")).toMatch(/^- time not given Lukukettu! · Teatteri Vantaa, Vantaa · /);
    expect(text).not.toMatch(/Barnlös|Murre|Hösten/);
  });
});

describe("small museums", () => {
  test("Merkki: workshops with their times, and no tours; the day is what the page says, not its address", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.merkki.push({ name: "Vikkelät viivat", day: SATURDAY, from: "14:00", to: "16:00", text: "Askartele uutiset itse.", slug: "viivat-31-1-26" }, { name: "Opastus", day: SATURDAY, from: "15:00", to: "16:00", text: "Kierros." });
    // The same on Museot.fi, where the time is missing: shown once
    at.hosts.museums.push({ id: 800, name: "Vikkelät viivat", museum: "Median museo ja arkisto Merkki", text: "x", days: "26.12.2026 - 26.12.2026" });
    const text = await at.answers.find({});
    expect(line(text, "Vikkelät")).toMatch(/^- 14:00–16:00 Vikkelät viivat\* · Median museo ja arkisto Merkki, Helsinki · .*viivat-31-1-26/);
    expect(text.match(/Vikkelät/g)).toHaveLength(1);
    expect(text).not.toContain("Opastus");
    at.clock.at = Date.parse("2026-12-26T16:30:00+02:00");
    expect(await at.answers.find({ when: "today" })).not.toContain("Vikkelät");
  });

  test("the Aviation Museum's loose data is read without its wrong times, and each event once", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.ilmailu.push({ name: "Loma \\\"hangaarissa\\\"", day: "2026-12-23", lastDay: "2027-01-06", text: "Omatoimista\naskartelua." }, { name: "Sarjakuvat", day: "2026-10-03", lastDay: "2027-03-31", text: "Näyttely." });
    const text = await at.answers.find({ area: "Vantaa" });
    expect(line(text, "Loma")).toMatch(/^- until 6 Jan Loma "hangaarissa"\* · Suomen Ilmailumuseo, Vantaa · price not given · "Omatoimista askartelua\." · /);
    expect(text.match(/hangaarissa/g)).toHaveLength(1);
    expect(text).not.toContain("Sarjakuvat");
  });

  test("the Theatre Museum: ranges that lack a month or a year, and a word before the days", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.teatterimuseo.push({ name: "Avoin paja", days: "26.–27.12.2026", text: "Työpaja 6–11-vuotiaille lapsille.", kind: "Vierailu" });
    expect(line(await at.answers.find({}), "Avoin paja")).toMatch(/^- until Sun 27 Dec Avoin paja\* · Teatterimuseo, Helsinki · |^- time not given Avoin paja/);
  });
});

describe("the church in Vantaa", () => {
  const club = (day: string, more: Partial<Show> = {}): Show => ({ name: "Perhekerho", day, from: "09:00", to: "11:00", slug: "perhekerho-2/1", text: "Toimintaa.", ...more });

  test("its clubs are with the regular sessions, one line for a club, and other events by their time", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.church.push(club(SATURDAY), club(SUNDAY, { slug: "perhekerho-2/2" }), { name: "Perhekirkko ja keitto", day: SUNDAY, from: "16:00", place: "Mallin kirkko" });
    const text = await at.answers.find({ area: "Vantaa" });
    expect(text).toMatch(/Found 2 on these days, 1 regular session and /);
    expect(text.indexOf("Perhekirkko")).toBeLessThan(text.indexOf("Regular sessions"));
    expect(text.indexOf("Perhekerho")).toBeGreaterThan(text.indexOf("Regular sessions"));
    expect(line(text, "Perhekerho")).toMatch(/^- Sat 26 Dec 09:00–11:00 Perhekerho · Mallilan kirkko, Vantaa · price not given · also Sun 27 · /);
    expect(line(text, "Perhekirkko")).toMatch(/^- 16:00 Perhekirkko/);
    const one = await at.answers.event({ id: idIn(line(text, "Perhekerho")) });
    expect(one).toContain("When: Saturday 26 December 2026, 09:00–11:00");
  });

  test("whatever is listed can be opened, also on the last day that can be asked for", async () => {
    const at = await program(FRIDAY);
    const last = "2028-12-24";
    at.hosts.places.church.push(club(last));
    await expect(at.answers.find({ from: addDays(last, 1) })).rejects.toThrow("within two years");
    expect(await at.answers.event({ id: idIn(line(await at.answers.find({ area: "Vantaa", from: last }), "Perhekerho")) })).toContain("When: Sunday 24 December 2028, 09:00–11:00");
  });

  test("page after page up to four, and then up to which day it's whole", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.church = Array.from({ length: 45 }, (_, i) => club(`2027-01-${String(4 + Math.floor(i / 5)).padStart(2, "0")}`, { slug: `kerho-${i}/1`, name: `Kerho ${i}` }));
    const text = await at.answers.find({ area: "Vantaa", from: "2027-01-04", to: "2027-01-31" });
    expect(text).toContain("NOT ALL: The church in Vantaa has more events on these 28 days than were read: only what's before Mon 11 Jan is all here.");
    expect(at.hosts.asked.filter((a) => a === "church")).toHaveLength(4);
  });

  test("a page that didn't understand the question is a failure, and one that says that there's nothing isn't", async () => {
    const at = await program(FRIDAY);
    expect(await at.answers.find({ area: "Vantaa" })).not.toContain("NOT ALL");
    const odd = await program(FRIDAY);
    odd.hosts.instead = (h) => (h.host === "kirkkovantaalla.fi" ? odd.hosts.usual({ ...h, path: h.path.replace("1750", "1") }) : undefined);
    expect(await odd.answers.find({ area: "Vantaa" })).toContain("NOT ALL: The church in Vantaa answered with something");
    const empty = await program(FRIDAY);
    empty.hosts.instead = (h) => (h.host === "kirkkovantaalla.fi" ? { body: '<form data-filters-active="true"></form>' } : undefined);
    expect(await empty.answers.find({ area: "Vantaa" })).toContain("NOT ALL: The church in Vantaa answered with something");
  });
});

describe("whatever happens to one page", () => {
  const isPlace = (h: Heard) => PLACES[h.host] !== undefined && !h.path.startsWith("/blogs");

  test("a page that's made in another way now is a failure of that place alone, never nothing on", async () => {
    const names = { "nukketeatterisampo.fi": "Nukketeatteri Sampo", "www.raatikko.fi": "Tanssiteatteri Raatikko", "kapsakki.fi": "Musiikkiteatteri Kapsäkki", "cirko.fi": "Cirko", "merkkiin.fi": "The media museum Merkki", "ilmailumuseo.fi": "The Aviation Museum", "teatterimuseo.fi": "The Theatre Museum", "kirkkovantaalla.fi": "The church in Vantaa", "hurjaruuth.fi": "Tanssiteatteri Hurjaruuth", "svenskateatern.fi": "Svenska Teatern", "www.netticket.fi": "NetTicket", "www.heureka.fi": "Heureka's day programme" };
    expect(Object.keys(names).toSorted()).toEqual(Object.keys(PLACES).toSorted());
    for (const [host, name] of Object.entries(names)) {
      const at = await program(FRIDAY);
      at.hosts.places.church.push({ name: "Perhepäivä", day: SATURDAY, from: "10:00" });
      // The same words, in other tags
      at.hosts.instead = (h) => (h.host === host && isPlace(h) ? { body: at.hosts.usual(h).body!.replace(/class="[\w-]+/g, 'class="new').replace(/"@type"|<article|<div id|"events"|nimi:/g, "<x ") } : undefined);
      const text = await at.answers.find({});
      expect(text.split("\n")[1], host).toBe(`NOT ALL: ${name} answered with something this server doesn't understand. It's asked again after 10:32.`);
      expect(text).toContain("Keppihevosajelua");
    }
  });

  test("all of them failing leaves the cities' events, every name, and an answer of a readable length", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (isPlace(h) ? "hang up" : undefined);
    const text = await at.answers.find({});
    expect(text).toContain("Keppihevosajelua");
    for (const name of ["Sampo", "Raatikko", "Kapsäkki", "Cirko", "Merkki", "Aviation", "Theatre Museum", "church in Vantaa", "Hurjaruuth", "Svenska", "NetTicket", "Heureka"]) expect(text.split("\n")[1]).toContain(name);
    expect(text.length).toBeLessThan(6_000);
  });

  test("no page is asked with anything but days, and nothing leads to another site", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.merkki.push({ name: "Paja lapsille", day: SATURDAY, from: "10:00", to: "11:00", slug: "x\"><script>" });
    const text = await at.answers.find({ age: 5, words: "paja" });
    expect(text).not.toContain("<script>");
    for (const h of at.hosts.heard.filter(isPlace)) expect(decodeURIComponent(h.path)).not.toMatch(/paja|[?&]age|=5\b/);
  });
});

test("days as pages write them", () => {
  const day = (d: string) => ({ day: d, lastDay: d });
  expect(spanIn("16.1.2027")).toEqual(day("2027-01-16"));
  expect(spanIn("24.2.–20.3.2027")).toEqual({ day: "2027-02-24", lastDay: "2027-03-20" });
  expect(spanIn("9.1.-23.1.2027")).toEqual({ day: "2027-01-09", lastDay: "2027-01-23" });
  expect(spanIn("Vierailuesitys 23.–24.1.2027")).toEqual({ day: "2027-01-23", lastDay: "2027-01-24" });
  expect(spanIn("26.11.2026 – 20.3.2027")).toEqual({ day: "2026-11-26", lastDay: "2027-03-20" });
  expect(spanIn("27.12.–10.1.2027")).toEqual({ day: "2026-12-27", lastDay: "2027-01-10" });
  for (const no of ["31.2.2027", "tammikuu", "20.3.2027–1.2.2027", "116.1.20271"]) expect(spanIn(no)).toBeUndefined();
  expect(momentAt("2027-03-28", "03:30")).toBeUndefined();
  expect(momentAt("2027-01-01", "00:30")).toBe(Date.parse("2027-01-01T00:30:00+02:00"));
  expect(momentAt("2027-10-31", "03:30")).toBe(Date.parse("2027-10-31T03:30:00+03:00"));
});

test("two days or two starts aren't one long one, and a night ends the next day", () => {
  // The second day would be lost without a word: such a line counts as one that can't be read
  for (const two of ["5.1.2027 ja 12.1.2027", "5.1. ja 12.1.2027", "24.2.–20.3.2027, 1.4.2027"]) expect(spanIn(two), two).toBeUndefined();
  expect(hoursIn("klo 13.00 ja 15.00")).toEqual({ time: "13:00" });
  expect(hoursIn("klo 13.00 – 15.00")).toEqual({ time: "13:00", until: "15:00" });
  const night = eventOf({ id: "a:1", name: { fi: "x" }, place: "p", city: "Vantaa", link: "l", day: SATURDAY, time: "20:00", until: "01:00" });
  expect(night.over).toBe(momentAt(SUNDAY, "01:00"));
  expect(eventOf({ ...night, city: "Vantaa", link: "l", until: "24:00", lastDay: SATURDAY }).over).toBe(momentAt(SUNDAY, "00:00"));
});

test("Merkki: two starts on a day are two times", async () => {
  const at = await program(FRIDAY);
  at.hosts.places.merkki.push({ name: "Lehtipaja", day: SATURDAY, from: "13:00", to: "14:00", text: "Askartele." });
  at.hosts.instead = (h) => (h.host === "merkkiin.fi" ? { body: at.hosts.usual(h).body!.replace("13.00–14.00", "13.00 ja 15.00") } : undefined);
  expect(line(await at.answers.find({}), "Lehtipaja")).toMatch(/^- 13:00 Lehtipaja\* · .* · also 15:00 · /);
});

describe("Cirko's days without a year", () => {
  /** The days that are told, on a page that lists its shows by their first day */
  const days = async (now: string, shows: string[][], change = (body: string) => body) => {
    const at = await program(now);
    at.hosts.places.cirko = shows.flatMap((of, i) => of.map((d): Show => ({ name: `Ryhmä ${"abcdef"[i]}`, day: d, from: "12:30" })));
    at.hosts.instead = (h) => (h.host === "cirko.fi" ? { body: change(at.hosts.usual(h).body!) } : undefined);
    const { events, missing } = await at.readers.find((r) => r.prefixes[0] === "cirko")!.find({ from: "2026-01-01", to: "2029-01-01" });
    return [events.map((e) => e.day).join(" "), missing.join(" ")];
  };
  const SEASON = [["2027-02-06", "2027-02-13", "2027-09-25"], ["2027-03-13"], ["2027-11-06", "2027-11-13"]];

  test("the order of the page tells the year: a day in November after May is the next one's", async () => {
    expect(await days(FRIDAY, SEASON)).toEqual(["2027-02-06 2027-02-13 2027-09-25 2027-03-13 2027-11-06 2027-11-13", ""]);
    expect(await days("2027-01-10T10:00:00+02:00", SEASON)).toEqual(["2027-02-06 2027-02-13 2027-09-25 2027-03-13 2027-11-06 2027-11-13", ""]);
  });

  test("past New Year, what has just been is last year's", async () => {
    expect(await days("2027-01-03T10:00:00+02:00", [["2026-12-28", "2027-01-09"], ["2027-02-06"]])).toEqual(["2026-12-28 2027-01-09 2027-02-06", ""]);
  });

  test("days that the order can't explain are left out", async () => {
    // Shows that ended long ago are still there: nothing tells that, and next year's would be wrong
    expect((await days("2027-09-20T10:00:00+03:00", SEASON))[0]).toBe("");
  });

  test("what stays unclear is left out and counted, unless its weekday tells", async () => {
    expect(await days("2027-01-03T10:00:00+02:00", [["2026-12-28"]])).toEqual(["", "1 of Cirko's shows is left out: its page gives days without a year, and it isn't clear which year is meant."]);
    // 28 December is a Monday in 2026, and a Tuesday in 2027
    expect(await days("2027-01-03T10:00:00+02:00", [["2026-12-28"]], (body) => body.replace("28.12.", "ti 28.12."))).toEqual(["2027-12-28", ""]);
  });
});
