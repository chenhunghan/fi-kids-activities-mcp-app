/** kids_find: what comes in, what's left out, in which order, and what it says when something is missing. */
import { describe, expect, test } from "vitest";
import { Answers } from "../src/answers.ts";
import type { Event } from "../src/data/events.ts";
import type { Reader } from "../src/data/reader.ts";
import type { Sources } from "../src/data/readers.ts";
import { addDays } from "../src/when.ts";
import { ESPOO, HELSINKI } from "./emulator/hosts.ts";
import type { Show } from "./emulator/places.ts";
import { eventIn } from "./emulator/samples.ts";
import { program } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";
const [SATURDAY, SUNDAY] = ["2026-12-26", "2026-12-27"];
/** The places' own pages, by city */
const IN_VANTAA = ["heurekaday", "raatikko", "ilmailu", "church", "netticket"];
const IN_HELSINKI = ["sampo", "kapsakki", "cirko", "merkki", "teatterimuseo", "hurjaruuth", "svenska"];
const line = (text: string, part: string): string => text.split("\n").find((l) => l.startsWith("- ") && l.includes(part)) ?? "";
const lines = (text: string): string[] => text.split("\n").filter((l) => l.startsWith("- "));

describe("the coming weekend", () => {
  test("things on one date by time, then the playgrounds, then what runs for longer", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.find({});
    expect(text.split("\n")[0]).toBe("For children, Saturday 26 – Sunday 27 December 2026, Helsinki, Espoo and Vantaa. Found 9 on these days, 1 regular session and 3 that run for longer.");
    const order = ["Vesirata", "Keppihevosajelua", "Lapsen kanssa", "Lukukoira", "Nukketeatteri", "Perhetapahtuma: Keksitty", "\nSunday 27 December\n", "Satutunti", "Työpaja: koristeita", "Let’s play!", "Perhekerho", "Lyhtyjen niitty", "Otuspolku", "Satukone"].map((name) => text.indexOf(name));
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    // One line for a series, with its other date
    expect(line(text, "Vesirata")).toBe("- 10:00–15:00 Vesirata · Esimerkkihalli, Espoo · price not given · also Sun 27 · espooevents:pool1");
    expect(line(text, "Satutunti")).toBe("- 10:30–11:00 Satutunti · Mallikirjasto, Helsinki · free · ages 3–6 · helsinki:story");
    expect(line(text, "Lukukoira")).toContain("Mallilan kirjasto, Vantaa · free · ages 7+");
    expect(line(text, "koristeita")).toContain('· "Osallistuminen museon pääsylipulla. 6 € / 3 €." ·');
    // Found by its words, without an end
    expect(line(text, "Nukketeatteri")).toBe("- 15:00 Nukketeatteri: Keksitty kettu* · Teatteri Keksitty, Helsinki · 18 € · helsinki:show");
    expect(line(text, "Lyhtyjen")).toMatch(/^- until 31 Dec Lyhtyjen niitty · /);
    // A museum's own entry: with its link and its words
    expect(line(text, "Lapsen kanssa")).toBe('- 12:30–14:30 Lapsen kanssa -taidepaja: Linnat* · HAM, Helsinki · price not given · "Maalataan yhdessä. Osallistumismaksu 10 euroa." · https://www.hamhelsinki.fi/posts/lapsen-kanssa/ · ham:501');
    // From a page without times
    expect(line(text, "Keksitty · Helsingin")).toBe('- time not given Perhetapahtuma: Keksitty · Helsingin Taidehalli, Helsinki · price not given · "Työpaja koko perheelle..." · https://museot.fi/nayttelykalenteri/?nayttely_id=701 · museot:701');
    for (const never of ["museot:702", "muualla", "-20 %", "Vauvojen aamu", "Luento", "Yleisöopastus", "Pianotunnit", "Lumilinna", "espoo_le", "playseries"]) expect(text).not.toContain(never);
    expect(text).toContain("Left out: 1 hobby course, 1 cancelled.");
    expect(text).toMatch(/Not covered: .*Facebook, Tiketti, cinemas, other parishes than Vantaa's.*Data: City of Helsinki, CC BY 4\.0; City of Espoo, CC BY 4\.0; Museot\.fi, a museum calendar; own pages of HAM, Amos Rex, .*Heureka, .*\. Read 10:21\.$/);
    expect(text.length).toBeLessThan(5_000);
  });

  test("the same event in both cities, or twice in one, comes once", async () => {
    const at = await program(FRIDAY);
    const twin = { name: "Kaksoset", day: SATURDAY, from: "10:00", to: "11:00", place: "museum" as const };
    at.hosts.cities.helsinki.push(eventIn("helsinki", { ...twin, id: "helsinki:twin" }));
    at.hosts.cities.espoo.push(eventIn("espoo", { ...twin, id: "espooevents:twin" }), eventIn("espoo", { ...twin, id: "espooevents:twin2" }));
    expect((await at.answers.find({})).match(/Kaksoset/g)).toHaveLength(1);
  });

  test("the same name for other ages, or at another price, stays apart", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(...([[0, 1], [2, 3]] as const).map((ages, i) => eventIn("helsinki", { name: "Muskari", day: SATURDAY, from: `1${i}:00`, to: `1${i}:30`, ages: [...ages] })));
    const text = await at.answers.find({});
    expect(lines(text).filter((l) => l.includes("Muskari")).map((l) => /ages ([^·]+) ·/.exec(l)![1])).toEqual(["up to 1", "2–3"]);
  });

  test("what's over today is left out and counted, and what's still on stays", async () => {
    const at = await program("2026-12-26T14:20:00+02:00");
    at.hosts.cities = (await program(FRIDAY)).hosts.cities;
    process.env["FAKE_HOSTS"] = at.hosts.url;
    const text = await at.answers.find({ when: "today" });
    expect(line(text, "Lukukoira")).toBe("");
    expect(line(text, "Keppihevosajelua")).toContain("12:00–16:00");
    expect(line(text, "Vesirata")).not.toContain("also");
    expect(text).toMatch(/Left out: .*\d+ already over today/);
  });

  test("two or three days on end are told with both ends, and more is running for longer", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(eventIn("helsinki", { name: "Leiri", day: SATURDAY, from: "09:00", to: "16:00", lastDay: SUNDAY }), eventIn("helsinki", { name: "Kymmenen päivää", day: SATURDAY, from: "09:00", to: "16:00", lastDay: "2027-01-04" }), eventIn("helsinki", { name: "Ei loppua", day: SATURDAY, to: null }));
    const text = await at.answers.find({});
    expect(line(text, "Leiri")).toMatch(/^- 09:00 until Sun 27 Dec 16:00 Leiri · /);
    expect(line(text, "Kymmenen")).toMatch(/^- until 4 Jan Kymmenen päivää · /);
    expect(line(text, "Ei loppua")).toMatch(/^- time not given Ei loppua · /);
  });
});

describe("what was asked for", () => {
  test("a city or a district: only its services are asked, and never which district", async () => {
    const at = await program(FRIDAY);
    const vantaa = await at.answers.find({ area: "Vantaa" });
    expect(lines(vantaa)).toHaveLength(2);
    expect(vantaa).toContain("Lukukoira");
    expect(vantaa).toContain("Otuspolku");
    expect(new Set(at.hosts.asked)).toEqual(new Set(["helsinki", "museot", ...IN_VANTAA]));
    const kallio = await at.answers.find({ area: "Kallio" });
    expect(kallio).toContain("2026, Kallio in Helsinki. Found 2 ");
    expect(lines(kallio)).toHaveLength(2);
    // A museum's own events name no district, so they'd never be in Kallio's: it says so
    expect(kallio).toContain("ask for Helsinki to get them");
    expect(new Set(at.hosts.asked)).toEqual(new Set(["helsinki", "museot", ...IN_VANTAA]));
    const espoo = await at.answers.find({ area: "Espoo" });
    expect(espoo).not.toMatch(/, (Helsinki|Vantaa) ·/);
    for (const { path } of at.hosts.heard) expect(path).not.toMatch(/kallio|linjat|vantaa/i);
  });

  test("a district without anything says how much there's in the whole city", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.find({ area: "Lauttasaari" });
    expect(lines(text)).toEqual([]);
    expect(text).toMatch(/Nothing in the data for this\..*Helsinki as a whole has \d+/s);
  });

  test("an age: ones that don't fit go out and are counted, ones without ages stay and it says so", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.find({ age: 8 });
    expect(text).not.toContain("Satutunti");
    expect(text).toContain("Lukukoira");
    expect(text).toContain("Keppihevosajelua");
    expect(text).toMatch(/Age 8: 1 left out whose ages don't fit\. No ages on a line: the data gives none, so check whether it suits\./);
    // 0 is an age
    expect(await at.answers.find({ age: 0 })).toContain("Age 0: 2 left out");
  });

  test("free only: what the data calls free, and nothing that's free only for children", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Lapset ilmaiseksi", day: SATURDAY, from: "10:00", to: "11:00", prices: ["15 €", "0 €"] }));
    const text = await at.answers.find({ freeOnly: true });
    for (const l of lines(text)) expect(l).toMatch(/ · free(, but its text names a price)? · /);
    expect(text).not.toContain("Lapset ilmaiseksi");
    expect(text).toMatch(/Free is only what the data calls free/);
  });

  test("words are looked for in the names, short texts and places, in every language; none is none", async () => {
    const at = await program(FRIDAY);
    expect(lines(await at.answers.find({ words: "story" }))).toHaveLength(1);
    expect(lines(await at.answers.find({ words: "SATUJA kirjasto" }))).toHaveLength(1);
    const none = await at.answers.find({ words: "lohikäärme" });
    expect(none).toMatch(/Nothing in the data for this\..*Without the words, .* there are 13/s);
    for (const { path } of at.hosts.heard) expect(decodeURIComponent(path)).not.toMatch(/story|lohik/);
  });

  test("empty strings and nulls are taken as not given", async () => {
    const at = await program(FRIDAY);
    const plain = await at.answers.find({});
    expect(await at.answers.find({ when: "", from: "", to: null, area: "", age: "", freeOnly: null, words: " ", page: null })).toBe(plain);
  });

  test("20 lines a page, at most 5 that run for longer beside the others, and every one on some page", async () => {
    const at = await program(FRIDAY);
    for (let i = 0; i < 30; i++) at.hosts.cities.helsinki.push(eventIn("helsinki", { id: `helsinki:n${i}`, name: `Paja nro ${i}`, day: SATURDAY, from: "10:00", to: "11:00" }));
    for (let i = 0; i < 9; i++) at.hosts.cities.espoo.push(eventIn("espoo", { id: `espooevents:l${i}`, name: `Näyttely nro ${i}`, day: "2026-12-01", lastDay: `2027-01-${10 + i}` }));
    const all: string[] = [];
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const text = await at.answers.find({ page });
      const now = lines(text);
      expect(now.length).toBeLessThanOrEqual(20);
      if (page === 1) expect(now.filter((l) => l.startsWith("- until"))).toHaveLength(5);
      pages = Number(/Page \d+ of (\d+)/.exec(text)![1]);
      all.push(...now.map((l) => l.split(" · ").at(-1)!));
    }
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(9 + 30 + 1 + 3 + 9);
    await expect(at.answers.find({ page: 40 })).rejects.toThrow(`There are only ${pages} pages`);
  });
});

describe("an answer that isn't whole says so", () => {
  test("a city that fails is named, with the other one's events, and isn't asked again for ten minutes", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (h.host === ESPOO ? "hang up" : undefined);
    const text = await at.answers.find({});
    expect(text.split("\n")[1]).toBe("NOT ALL: Espoo's event service didn't answer. It's asked again after 10:23. Helsinki's copies of Espoo's events are here instead: they have no ages, and some may be missing.");
    expect(text).toContain("Keppihevosajelua");
    at.hosts.instead = () => undefined;
    const before = at.hosts.heard.length;
    await at.answers.find({});
    expect(at.hosts.heard.length).toBe(before);
    at.clock.at += 601_000;
    expect(await at.answers.find({})).not.toContain("NOT ALL");
  });

  test("when everything asked for fails, it's an error and not an empty list", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = () => ({ status: 500, body: "{}" });
    await expect(at.answers.find({ area: "Kallio" })).rejects.toThrow("Nothing could be looked up. Helsinki's event service answered with an error (500).");
    await expect(at.answers.find({})).rejects.toThrow(/Helsinki's.*Espoo's.*HAM.*Amos Rex.*Museot\.fi/s);
  });

  test("a page that isn't understood, a refusal, and other days than asked for are failures", async () => {
    for (const [body, said] of [["<html>", "doesn't understand"], ['{"data":[]}', "doesn't understand"], ['{"meta":{"count":3,"next":null},"data":[]}', "doesn't understand"]] as const) {
      const at = await program(FRIDAY);
      at.hosts.instead = () => ({ body });
      await expect(at.answers.find({ area: "Espoo" })).rejects.toThrow(said);
    }
    const no = await program(FRIDAY);
    no.hosts.instead = () => ({ status: 429, headers: { "Retry-After": "3600" } });
    await expect(no.answers.find({ area: "Espoo" })).rejects.toThrow("turned this server's request away. It's asked again after 11:21");
    // As a service does that ignores the days
    const odd = await program(FRIDAY);
    odd.hosts.instead = (h) => odd.hosts.usual({ ...h, path: h.path.replace(/start=[^&]*&end=[^&]*/, "").replace("sort=start_time", "sort=x") });
    odd.hosts.cities.espoo.push(eventIn("espoo", { day: "2027-06-01", from: "10:00", to: "11:00" }));
    expect(await odd.answers.find({ area: "Espoo" })).toContain("NOT ALL: Espoo's event service answered about other days than were asked for.");
  });

  test("no event with a children's keyword can mean that the keywords aren't known any more: the others tell", async () => {
    const at = await program(FRIDAY);
    // Espoo does this for one unknown keyword: nothing, and no error
    at.hosts.instead = (h) => (h.path.includes("keyword=") ? { body: '{"meta":{"count":0,"next":null},"data":[]}' } : undefined);
    expect(await at.answers.find({ area: "Espoo" })).toContain("Vesirata");
    const empty = await program(FRIDAY);
    empty.hosts.cities.espoo = [];
    empty.hosts.museums.splice(1, 1);
    expect(await empty.answers.find({ area: "Espoo" })).toMatch(/NOT ALL: Espoo's event service gave no events at all.*Nothing in the data for this\./s);
    // Only for adults: then there's really nothing
    const adults = await program(FRIDAY);
    adults.hosts.museums.splice(1, 1);
    adults.hosts.cities.espoo = [eventIn("espoo", { name: "Luento", keywords: [], day: SATURDAY, from: "10:00", to: "11:00" })];
    const none = await adults.answers.find({ area: "Espoo" });
    expect(none).toContain("Nothing in the data for this.");
    expect(none).not.toContain("NOT ALL");
  });

  test("a search by words that a city ignores or that fails is told", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki[0]!.name = { fi: "Keppihevosajelua, lapset ja aikuiset" };
    at.hosts.instead = (h) => (h.path.includes("full_text=") ? { body: '{"meta":{"count":0,"next":null},"data":[]}' } : undefined);
    expect(await at.answers.find({ area: "Helsinki" })).toContain("NOT ALL: Helsinki's event service didn't search by words");
    const fails = await program(FRIDAY);
    fails.hosts.instead = (h) => (h.path.includes("full_text=") ? "hang up" : undefined);
    const text = await fails.answers.find({ area: "Helsinki" });
    expect(text).toMatch(/NOT ALL: Only events with a children's keyword.*didn't answer/);
    expect(text).toContain("Keppihevosajelua");
  });

  test("more events than are read, or a later page that fails: up to which day it's whole", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => eventIn("espoo", { name: `Paja ${i}`, day: addDays("2027-01-01", Math.floor(i / 20)), from: "10:00", to: "11:00" }));
    const at = await program(FRIDAY);
    at.hosts.cities.espoo = many(450);
    const text = await at.answers.find({ from: "2027-01-01", to: "2027-01-31", area: "Espoo" });
    expect(text).toContain("NOT ALL: Espoo's event service has 450 events for these days, and only 400 were read. Only what starts before Wed 20 Jan is all here.");
    expect(at.hosts.asked.filter((a) => a === "espoo")).toHaveLength(4);

    const broken = await program(FRIDAY);
    broken.hosts.cities.espoo = many(250);
    broken.hosts.instead = (h) => (h.path.includes("&page=2") ? { status: 502 } : undefined);
    expect(await broken.answers.find({ from: "2027-01-01", to: "2027-01-31", area: "Espoo" })).toContain("NOT ALL: Only 100 of 250 events were read: Espoo's event service answered with an error (502).");
    // Half an answer isn't kept for an hour
    broken.hosts.instead = () => undefined;
    broken.clock.at += 601_000;
    expect(await broken.answers.find({ from: "2027-01-01", to: "2027-01-31", area: "Espoo" })).not.toContain("NOT ALL");
  });

  test("when Espoo fails, Helsinki's copies of its events stand in, and it says that they lack the ages", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (h.host === ESPOO ? { status: 500 } : undefined);
    for (const area of ["Espoo", ""]) {
      const text = await at.answers.find({ area });
      expect(line(text, "koristeita")).toContain("espoo_le:copy");
      expect(text.split("\n")[1]).toBe("NOT ALL: Espoo's event service answered with an error (500). It's asked again after 10:31. Helsinki's copies of Espoo's events are here instead: they have no ages, and some may be missing.");
      expect(text).toMatch(/Data: City of Helsinki, CC BY 4\.0; /);
      expect(text).not.toContain("City of Espoo, CC BY");
    }
    expect(await at.answers.event({ id: "espoo_le:copy" })).toContain("koristeita");
    // Both cities fail: no copies either
    const none = await program(FRIDAY);
    none.hosts.instead = (h) => (h.host === ESPOO || h.host === HELSINKI ? { status: 500 } : undefined);
    expect(await none.answers.find({ area: "Espoo" })).toMatch(/NOT ALL: Espoo's[^.]*\.[^.]*\.(?! Helsinki's copies)/);
  });

  test("free in the data with a price in its text says so on its line, and 0 € is no price", async () => {
    const at = await program(FRIDAY);
    const day = { day: SATURDAY, from: "10:00", to: "11:00", free: true };
    at.hosts.cities.helsinki.push(eventIn("helsinki", { ...day, name: "Talvipäivä", text: "Vapaa pääsy. Poniajelu 7 €." }), eventIn("helsinki", { ...day, name: "Avoimet ovet", text: "Hinta 0 €, 0,00 euroa." }), eventIn("helsinki", { ...day, name: "Makkaranpaisto", more: { offers: [{ is_free: true, price: null, description: { fi: "makkara 2,50€" }, info_url: null }] } }));
    const text = await at.answers.find({ freeOnly: true });
    expect(line(text, "Talvipäivä")).toContain(" · free, but its text names a price · ");
    expect(line(text, "Makkaranpaisto")).toContain(" · free, but its text names a price · ");
    expect(line(text, "Avoimet")).toContain(" · free · ");
  });

  test("Annantalo's events come from two programs of the city, and neither is left out", async () => {
    const at = await program(FRIDAY);
    for (const source of ["kulke", "jiiri"]) at.hosts.cities.helsinki.push(eventIn("helsinki", { id: `${source}:1`, source, name: `Esitys ${source}`, day: SATURDAY, from: "11:00", to: "12:00" }));
    const text = await at.answers.find({});
    expect(text).toContain("kulke:1");
    expect(text).toContain("jiiri:1");
    expect(await at.answers.event({ id: "jiiri:1" })).toContain("Esitys jiiri");
  });

  test("Espoo's copies in Helsinki's data are left out, also when it sends them unasked", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (h.host === HELSINKI ? at.hosts.usual({ ...h, path: h.path.replace("data_source", "ignored") }) : undefined);
    at.hosts.cities.helsinki.push(eventIn("helsinki", { id: "espoo_le:only", name: "Kopio", day: SATURDAY, from: "10:00", to: "11:00", source: "espoo_le" }));
    expect(await at.answers.find({})).not.toContain("Kopio");
  });

  test("an answer that's far too long isn't read to its end", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (h.host === ESPOO ? { body: " ".repeat(6_000_001) + at.hosts.usual(h).body! } : undefined);
    expect(await at.answers.find({})).toContain("NOT ALL: Espoo's event service didn't answer.");
  });

  test("an entry that can't be read is counted", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => {
      if (h.host !== ESPOO) return undefined;
      const list = JSON.parse(at.hosts.usual(h).body!) as { data: unknown[] };
      list.data.push({ ...eventIn("espoo", { day: SATURDAY }), start_time: "soon" }, { ...eventIn("espoo", { day: SATURDAY }), name: null });
      return { body: JSON.stringify(list) };
    };
    expect(await at.answers.find({ area: "Espoo" })).toContain("NOT ALL: 2 entries of Espoo's event service couldn't be read.");
  });

  test("a long answer keeps its last lines, and what's missing", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.espoo = Array.from({ length: 60 }, (_, i) => eventIn("espoo", { name: `Paja ${i} ${"pitkä nimi ".repeat(30)}`, day: SATURDAY, from: "10:00", to: "11:00", prices: [`${"hinta ".repeat(40)}`, "x ".repeat(100)] }));
    at.hosts.instead = (h) => (h.host === HELSINKI ? "hang up" : undefined);
    const text = await at.answers.find({});
    expect(text.length).toBeLessThan(8_000);
    expect(text).toContain("NOT ALL: Helsinki's event service");
    expect(text).toMatch(/Read 10:21\.$/);
  });
});

describe("what's kept", () => {
  test("a city's answer for an hour, also for another age or area, and a museum's for six", async () => {
    const at = await program(FRIDAY);
    await at.answers.find({});
    const first = at.hosts.asked;
    expect(first.toSorted()).toEqual(["amosrex", "espoo", "ham", "helsinki", "helsinki", "museot", ...IN_VANTAA, ...IN_HELSINKI].toSorted());
    await at.answers.find({ age: 5, freeOnly: true });
    await at.answers.find({ area: "Kallio" });
    at.clock.at += 59 * 60_000;
    expect(await at.answers.find({})).toContain("Read 10:21.");
    expect(at.hosts.asked).toHaveLength(first.length);
    at.clock.at += 2 * 60_000;
    await at.answers.find({});
    expect(at.hosts.asked.slice(first.length).toSorted()).toEqual(["espoo", "helsinki", "helsinki"]);
  });

  test("what can't be kept is answered all the same", async () => {
    const at = await program(FRIDAY);
    const put = at.kept.put.bind(at.kept);
    at.kept.put = (name, value, ms) => {
      if (/^(events|news|museot)/.test(name)) throw new Error("string or blob too big: SQLITE_TOOBIG");
      put(name, value, ms);
    };
    expect(await at.answers.find({})).toContain("Keppihevosajelua");
    expect(await at.answers.news({})).toContain("Loma tiedekeskuksessa");
  });

  test("four prices are all told, and a long one doesn't fill the storage", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Neljä hintaa", day: SATURDAY, from: "10:00", to: "11:00", prices: ["15 €", "7 €", "5 €", "0 €"] }));
    expect(line(await at.answers.find({}), "Neljä")).toContain(" · 15 € / 7 € / 5 € / 0 € · ");
  });

  test("two questions at once ask once", async () => {
    const at = await program(FRIDAY);
    const [a, b] = await Promise.all([at.answers.find({ area: "Espoo" }), at.answers.find({ area: "Espoo", age: 5 })]);
    expect([a, b].every((t) => t.includes("Vesirata"))).toBe(true);
    expect(at.hosts.asked.toSorted()).toEqual(["espoo", "museot"]);
  });

  test("60 requests an hour to a city, counted from each one's own time", async () => {
    const at = await program(FRIDAY);
    const ask = (i: number) => at.answers.find({ area: "Espoo", from: addDays("2027-02-01", i) });
    at.hosts.cities.espoo = Array.from({ length: 70 }, (_, i) => eventIn("espoo", { day: addDays("2027-02-01", i), from: "10:00", to: "11:00" }));
    for (let i = 0; i < 60; i++) {
      if (i === 30) at.clock.at += 40 * 60_000;
      await ask(i);
    }
    expect(await ask(60)).toContain("NOT ALL: Espoo's event service has been asked 60 times in the last hour, the most this server does. It can go on after 11:21.");
    expect(at.hosts.asked.filter((a) => a === "espoo")).toHaveLength(60);
    at.clock.at += 21 * 60_000;
    for (let i = 60; i < 70; i++) await ask(i);
    expect(at.hosts.asked.filter((a) => a === "espoo")).toHaveLength(70);
  });

  test("no request says who asks, and only days are in it", async () => {
    const at = await program(FRIDAY);
    await at.answers.find({ age: 5, words: "satu", area: "Kallio" });
    for (const { path, headers, host } of at.hosts.heard) {
      expect(headers["user-agent"]).toMatch(/^fi-kids-activities-mcp-app\/[\d.]+$/);
      for (const name of ["cookie", "referer", "origin"]) expect(headers).not.toHaveProperty(name);
      if (host === HELSINKI) expect([...new URL(path, "https://x").searchParams.keys()].filter((k) => !["format", "start", "end", "super_event_type", "include", "page_size", "sort", "data_source!", "keyword", "full_text", "full_text_language"].includes(k))).toEqual([]);
    }
  });
});

const where = (name: string, city = "Vantaa") => ({ location: { id: `test:${name}`, name: { fi: name }, address_locality: { fi: city } } });

describe("one event or two", () => {
  const cafe = (name: string, place: string, more: Partial<Parameters<typeof eventIn>[1]> = {}) => eventIn("helsinki", { name, day: SATURDAY, from: "10:00", to: "11:00", ...more, more: where(place) });
  const found = async (name: string, city: ReturnType<typeof eventIn>[], church: Partial<Show>[]) => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(...city);
    at.hosts.places.church.push(...church.map((s): Show => ({ name, day: SATURDAY, from: "10:00", to: "11:00", ...s })));
    return lines(await at.answers.find({ area: "Vantaa" })).filter((l) => l.includes(name));
  };

  test("the same name in two sources at another time or place is another event", async () => {
    expect(await found("Perhekahvila", [cafe("Perhekahvila", "Mallilan kirjasto")], [{ place: "Mallilan kirkko", from: "17:00", to: "18:00" }])).toHaveLength(2);
    // At the same time, and in the same part of the town
    expect(await found("Perhekahvila", [cafe("Perhekahvila", "Mallilan kirjasto")], [{ place: "Mallilan kirkko" }])).toHaveLength(2);
    expect(await found("Perhekahvila", [cafe("Perhekahvila", "Mallilan kirkko")], [{ place: "Mallilan kirkko", from: "17:00", to: "18:00" }])).toHaveLength(2);
    // Only one of them says when: what the first one lacks isn't hidden
    expect(await found("Perhekahvila", [cafe("Perhekahvila", "Mallilan kirkko", { from: undefined!, to: undefined! })], [{ place: "Mallilan kirkko" }])).toHaveLength(2);
  });

  test("one event whose place is written in another way comes once", async () => {
    for (const [one, other] of [["Mallilan kirkko", "Mallilan kirkko, alasali"], ["Mallila", "Mallilan kirkko"], ["Kulttuurikeskus Keksitty", "Keksitty"], ["", "Mallilan kirkko"]] as const) expect(await found("Joululaulut", [cafe("Joululaulut", one)], [{ place: other }]), one).toHaveLength(1);
    // Its own name says where it is
    expect(await found("Kuvitelman joulupolku", [cafe("Kuvitelman joulupolku", "Kuvitelma")], [{ place: "Vantaan seurakuntatalo" }])).toHaveLength(1);
  });

  test("a museum calendar's day without a time is the same as one with a time", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Lumipaja", day: SATURDAY, from: "12:00", to: "13:00", more: where("KEKSI Espoon kaupunginmuseo", "Espoo") }));
    at.hosts.museums.push({ id: 801, name: "Lumipaja", museum: "Espoon kaupunginmuseo, KEKSI", text: "x", days: "26.12.2026 - 26.12.2026" });
    expect(lines(await at.answers.find({ area: "Espoo" })).filter((l) => l.includes("Lumipaja"))).toEqual([expect.stringMatching(/^- 12:00–13:00 /)]);
  });

  test("groups of other ages at the same time are two, and each is found by its age", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(...([[3, 6], [7, 12]] as const).map((ages) => eventIn("helsinki", { name: "Taidepaja", day: SATURDAY, from: "10:00", to: "11:00", ages: [...ages] })));
    expect(lines(await at.answers.find({})).filter((l) => l.includes("Taidepaja"))).toHaveLength(2);
    expect(line(await at.answers.find({ age: 8 }), "Taidepaja")).toContain("ages 7–12");
  });
});

describe("a cancelled event", () => {
  type Made = Partial<Parameters<typeof eventIn>[1]>;
  const paja = (name: string, more: Made = {}, place = "KEKSI Espoon kaupunginmuseo") => eventIn("espoo", { name, day: SATURDAY, from: "12:00", to: "13:00", ...more, more: where(place, "Espoo") });
  /** The same workshop in Helsinki's data, which some enter there too */
  const there = (name: string, more: Made = {}, place = "KEKSI Espoon kaupunginmuseo", town = "Espoo") => eventIn("helsinki", { name, day: SATURDAY, from: "12:00", to: "13:00", ...more, more: where(place, town) });
  /** Its lines and how many are counted as cancelled, with the cities' entries and Museot.fi's */
  const listed = async (city: ReturnType<typeof eventIn>[], museums: { name: string; days?: string; museum?: string }[], ask: object = {}) => {
    const at = await program(FRIDAY);
    at.hosts.cities.espoo = [paja("Vesileikit"), ...city.filter((e) => e.data_source !== "helsinki")];
    at.hosts.cities.helsinki.push(...city.filter((e) => e.data_source === "helsinki"));
    at.hosts.museums.push(...museums.map((m, i) => ({ id: 801 + i, museum: "Espoon kaupunginmuseo, KEKSI", text: "x", days: "26.12.2026", ...m })));
    const text = await at.answers.find(ask);
    return [lines(text).filter((l) => /lumipaja/i.test(l)).map((l) => l.split(" · ").at(-1)), Number(/(\d+) cancelled/.exec(text)?.[1] ?? 0)];
  };

  test("is left out and counted once, also where another source still has it", async () => {
    for (const off of [paja("PERUTTU: Lumipaja"), paja("Peruttu - Lumipaja!", { status: "EventCancelled" }), paja("Lumipaja", { status: "EventCancelled" }), paja("Lumipaja", { status: "EventPostponed" })]) {
      expect(await listed([off], [{ name: "Lumipaja" }])).toEqual([[], 1]);
    }
    expect(await listed([paja("PERUTTU: Lumipaja"), there("Lumipaja", { ages: [3, 6] })], [])).toEqual([[], 1]);
    // The other way round, and in both
    expect(await listed([paja("Lumipaja")], [{ name: "PERUTTU: Lumipaja" }])).toEqual([[], 1]);
    expect(await listed([paja("PERUTTU: Lumipaja")], [{ name: "PERUTTU Lumipaja" }])).toEqual([[], 1]);
    // The whole time of an exhibition
    expect(await listed([paja("PERUTTU: Lumipaja", { lastDay: "2027-01-10" })], [{ name: "Lumipaja", days: "26.12.2026 - 3.1.2027" }])).toEqual([[], 1]);
  });

  test.each<[string, ReturnType<typeof eventIn>[], { name: string; days?: string; museum?: string }[], string[]]>([
    ["the other days of one that's open for longer", [paja("PERUTTU: Lumipaja")], [{ name: "Lumipaja", days: "26.12.2026 - 27.12.2026" }], ["museot:801"]],
    ["the same, of one that's cancelled without saying so in its name", [paja("Lumipaja", { status: "EventCancelled" })], [{ name: "Lumipaja", days: "26.12.2026 - 27.12.2026" }], ["museot:801"]],
    ["another day", [paja("PERUTTU: Lumipaja", { day: "2026-12-25" })], [{ name: "Lumipaja" }], ["museot:801"]],
    ["one at another museum", [paja("PERUTTU: Lumipaja")], [{ name: "Lumipaja", museum: "Suomen kello- ja korumuseo Kruunu" }], ["museot:801"]],
    // Its name has the place of one of them, which says nothing about the other one
    ["one at another museum, which is named after the first one's", [paja("PERUTTU: Keksin lumipaja")], [{ name: "Keksin lumipaja", museum: "Suomen kello- ja korumuseo Kruunu" }], ["museot:801"]],
    ["the next day, of which only one source knows", [paja("PERUTTU: Lumipaja"), there("Lumipaja")], [{ name: "Lumipaja", days: "26.12.2026 - 27.12.2026" }], ["museot:801"]],
    ["one that says no place", [paja("PERUTTU: Lumipaja", {}, "")], [{ name: "Lumipaja" }], ["museot:801"]],
    ["one that's called something else", [paja("PERUTTU: Lumipaja")], [{ name: "Iso lumipaja" }, { name: "Lumipaja vauvoille" }], ["museot:801", "museot:802"]],
    ["the same one at another time", [paja("PERUTTU: Lumipaja"), paja("Lumipaja", { id: "espooevents:later", from: "14:00", to: "15:00" })], [{ name: "Lumipaja" }], ["espooevents:later"]],
    ["the same one at another time, in another source", [paja("PERUTTU: Lumipaja"), there("Lumipaja", { id: "helsinki:later", from: "14:00", to: "15:00" })], [], ["helsinki:later"]],
    ["the days before, of one that's open for longer", [paja("PERUTTU: Lumipaja", { day: SUNDAY, lastDay: "2027-01-10" })], [{ name: "Lumipaja", days: "26.12.2026 - 3.1.2027" }], ["museot:801"]],
    ["the same one for other ages, in another source", [paja("PERUTTU: Lumipaja", { ages: [3, 6] }), there("Lumipaja", { id: "helsinki:big", ages: [7, 12] })], [], ["helsinki:big"]],
    ["one at a place of the same name in another town", [paja("PERUTTU: Lumipaja", {}, "KEKSI"), there("Lumipaja", { id: "helsinki:there" }, "KEKSI", "Helsinki")], [], ["helsinki:there"]],
    ["the same one for other ages", [paja("PERUTTU: Lumipaja", { ages: [3, 6] }), paja("Lumipaja", { id: "espooevents:big", ages: [7, 12] })], [], ["espooevents:big"]],
    ["one that the same city has again", [paja("PERUTTU: Lumipaja"), paja("Lumipaja", { id: "espooevents:again" })], [{ name: "Lumipaja" }], ["espooevents:again"]],
  ])("takes nothing else with it: %s", async (_, city, museums, stay) => {
    expect(await listed(city, museums, { from: "2026-12-25", to: SUNDAY })).toEqual([stay, 1]);
  });

  test.each([
    ["PERUTTU/CANCELLED: Lumipaja"], ["Peruttu / Inställt Lumipaja"], ["PERUTTU Lumipaja"], ["Peruttu! Lumipaja"], ["(Peruttu) Lumipaja"], ["[Peruttu] Lumipaja"], ["Peruttu – Lumipaja"],
    ["Lumipaja PERUTTU"], ["Lumipaja 26.12. PERUTTU"], ["Lumipaja (peruttu)"], ["Lumipaja - peruttu"], ["Lumipaja: Peruttu"], ["Lumipaja / cancelled"], ["Lumipaja PERUTTU/CANCELLED!"],
    ["Peruttu: Lumipaja (cancelled)"], ["PERUTTU Lumipaja PERUTTU"], ["Lumipaja (peruttu) (cancelled)"],
  ])("can be called %s", async (name) => {
    expect(await listed([paja(name)], [{ name: "Lumipaja" }])).toEqual([[], 1]);
  });
  test.each(["Peruttu lumipaja", "Lumipaja ja peruttu joulu", "Lumipaja, joka oli peruttu", "Perutturetki: Lumipaja", "Lumipaja: Peruttu joulu", "Lumipaja EIPERUTTU"])("isn't one that's really called %s", async (name) => {
    expect(await listed([paja(name, { id: "espooevents:real" })], [])).toEqual([["espooevents:real"], 0]);
  });

  test("one of two dates with the same page: the other one is on, and kids_event says which isn't", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.cirko.push(...([["PERUTTU: Sirkuspaja", SATURDAY], ["Sirkuspaja", SUNDAY]] as const).map(([name, day]) => ({ name, day, from: "14:00", slug: "sirkuspaja" })));
    const found = line(await at.answers.find({}), "Sirkuspaja");
    const text = await at.answers.event({ id: found.split(" · ").at(-1)! });
    expect(text).toMatch(/^Sirkuspaja\nWhen: Saturday 26 December 2026, 14:00 \(cancelled\); Sunday 27 December 2026, 14:00\n/);
  });

  test("is one on a place's own page and on a museum's too, and kids_event says so", async () => {
    const at = await program(FRIDAY);
    at.hosts.places.church.push({ name: "PERUTTU Perhekerho", day: SATURDAY, from: "10:00", slug: "perhekerho/7" }, { name: "Perunapaja", day: SATURDAY, from: "10:00" });
    at.hosts.posts.ham.push({ id: 511, at: "2026-12-20T10:00:00", slug: "x", title: "PERUTTU: Lasten savipaja", text: "Lapsille.", dates: [{ day: SATURDAY, from: "10:00" }] });
    at.hosts.museums.push({ id: 811, name: "Peruttu: Lasten yö", museum: "Suomen Ilmailumuseo", text: "x", days: "26.12.2026" });
    const text = await at.answers.find({});
    expect(text).not.toMatch(/PERUTTU/i);
    expect(line(text, "Perunapaja")).not.toBe("");
    expect(text).toContain("Left out: 1 hobby course, 4 cancelled.");
    const church = (await at.readers.find((r) => r.prefixes[0] === "vantaasrk")!.find({ from: SATURDAY, to: SUNDAY })).events.find((e) => e.out === "off")!;
    for (const id of [church.id, "ham:511", "museot:811"]) expect(await at.answers.event({ id })).toMatch(/^CANCELLED or postponed\.\nPERUTTU/i);
  });
});

describe("times as the source gives them", () => {
  test("what began before these days says since when", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(eventIn("helsinki", { name: "Yöleiri", day: "2026-12-25", from: "18:00", to: "12:00", lastDay: SUNDAY }));
    expect(line(await at.answers.find({}), "Yöleiri")).toMatch(/^- since Fri 25 Dec 18:00 until Sun 27 Dec 12:00 Yöleiri · /);
  });

  test("from midnight to midnight is a day without times, and an end at midnight is 24:00", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(
      eventIn("helsinki", { name: "Koko päivä", day: SATURDAY, from: "00:00", more: { end_time: "2026-12-26T22:00:00Z" } }),
      eventIn("helsinki", { name: "Valvojaiset", day: SATURDAY, from: "18:00", more: { end_time: "2026-12-26T22:00:00Z" } }),
      eventIn("helsinki", { id: "helsinki:show2", name: "Lasten näyttely", day: "2026-12-01", from: "00:00", more: { end_time: "2026-12-29T22:00:00Z" } }),
      eventIn("helsinki", { id: "helsinki:show3", name: "Toinen näyttely", day: "2026-12-01", from: "10:00", more: { end_time: "2026-12-29T22:00:00Z", enrolment_end_time: "2026-12-29T22:00:00Z" } }),
    );
    const text = await at.answers.find({});
    expect(line(text, "Koko päivä")).toMatch(/^- time not given Koko päivä · /);
    expect(line(text, "Valvojaiset")).toMatch(/^- 18:00–24:00 Valvojaiset · /);
    expect(await at.answers.event({ id: "helsinki:show2" })).toContain("When: Tuesday 1 December 2026 – Tuesday 29 December 2026\n");
    const other = await at.answers.event({ id: "helsinki:show3" });
    expect(other).toContain("When: Tuesday 1 December 2026 10:00 – Tuesday 29 December 2026 24:00\n");
    expect(other).toContain("Sign-up: until Tue 29 Dec 24:00\n");
  });

  test("HAM's workshop that has ended is over", async () => {
    const at = await program(FRIDAY);
    at.clock.at = Date.parse("2026-12-26T14:00:00+02:00");
    expect(line(await at.answers.find({ when: "today" }), "Lapsen kanssa")).toContain("12:30–14:30");
    at.clock.at = Date.parse("2026-12-26T14:31:00+02:00");
    expect(line(await at.answers.find({ when: "today" }), "Lapsen kanssa")).toBe("");
  });
});

test("with an area, events that don't say where they are are counted", async () => {
  const at = await program(FRIDAY);
  at.hosts.cities.helsinki.push(eventIn("helsinki", { name: "Paikaton juhla", day: SATURDAY, from: "10:00", to: "11:00", place: null }));
  expect(line(await at.answers.find({}), "Paikaton")).toContain("place not given");
  for (const area of ["Helsinki", "Vantaa", "Kallio"]) expect(await at.answers.find({ area }), area).toMatch(/Left out: .*\b1 whose place isn't given/);
  expect(await at.answers.find({})).not.toContain("whose place");
});

test("a month with thousands of events costs little computing: a name is made comparable once, not for each pair", async () => {
  let looked = 0;
  const events = (from: number): Event[] =>
    Array.from({ length: 300 }, (_, i) => ({
      id: `made:${from + i}`,
      get name() {
        looked++;
        return { fi: `Paja ${from + i}` };
      },
      short: {}, place: "Talo", placeId: "", city: "Helsinki", areas: ["helsinki"], day: SATURDAY, series: false, free: true, prices: [], paid: false, why: "keyword",
    }));
  const readers = [0, 300].map((from): Reader => ({ prefixes: ["made"], cities: ["Helsinki"], districts: false, hours: 6, credit: "Made", find: async () => ({ at: 0, events: events(from), missing: [], broken: false }), one: async () => undefined }));
  const answers = new Answers({ readers } as unknown as Sources, () => Date.parse(FRIDAY));
  expect(await answers.find({})).toContain("Found 600 on these days");
  expect(looked).toBeLessThan(600 * 30);
});

test("the most that one question can ask of all services stays under the 50 that Cloudflare's free plan allows", async () => {
  const at = await program(FRIDAY);
  const { cities, posts, places } = at.hosts;
  const more = <T>(n: number, one: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => one(i));
  cities.helsinki = more(500, (i) => eventIn("helsinki", { name: `Lapset ${i}`, day: SATURDAY, from: "10:00", source: i % 2 ? "espoo_le" : "helsinki" })).flatMap((e) => [e, { ...e, id: `${e.id}b` }]);
  for (const venue of ["ham", "amosrex"] as const) posts[venue] = more(500, (i) => ({ ...posts[venue][0]!, id: i + 1 }));
  for (const place of ["sampo", "raatikko", "church"] as const) places[place] = more(200, (i): Show => ({ name: `Esitys ${i}`, day: SATURDAY, from: "10:00", slug: `esitys/${i}` }));
  // The keywords give nothing, so that everything is asked for; Espoo fails after its first answer, so that the copies are asked for too; Heureka's part of a page is gone
  let espoo = 0;
  at.hosts.instead = (h) => {
    if (h.host === ESPOO) return espoo++ ? { status: 500 } : { body: '{"meta":{"count":0,"next":null},"data":[]}' };
    if (h.path.includes("section_id")) return { status: 404 };
    return h.host === HELSINKI && h.path.includes("&keyword=") ? { body: '{"meta":{"count":0,"next":null},"data":[]}' } : undefined;
  };
  await at.answers.find({ from: SATURDAY, to: "2027-01-25" });
  const by = Object.fromEntries([...new Set(at.hosts.asked)].map((name) => [name, at.hosts.asked.filter((a) => a === name).length]));
  expect(by).toMatchObject({ helsinki: 18, espoo: 2, ham: 4, amosrex: 4, church: 4, sampo: 2, raatikko: 2, heurekaday: 2 });
  // docs/STATUS.md names this number: a new source has to fit under 50 with it
  expect(at.hosts.asked).toHaveLength(47);
});
