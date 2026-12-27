/** kids_event and kids_venue_news. */
import { describe, expect, test } from "vitest";
import { VENUES } from "../src/data/venues.ts";
import { eventIn } from "./emulator/samples.ts";
import { program } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";

describe("one event", () => {
  test("everything about it, in the city's words", async () => {
    const at = await program(FRIDAY);
    expect(await at.answers.event({ id: "espooevents:workshop" })).toBe(`Työpaja: koristeita
In English: Workshop: decorations
When: Sunday 27 December 2026, 11:30–13:30
Where: Museo Kuvitelma, Keksitynkatu 1, 00000 Espoo
Price: "Osallistuminen museon pääsylipulla. 6 € / 3 €."
Ages: not given
Sign-up: nothing about it in the data
About: "Tehdään koristeita pahvista & paperista. Tervetuloa!"
Link: https://museo.example/tyopaja
For children: marked "families with children" in the data. Organiser: "Museo Kuvitelma"
Data: City of Espoo, CC BY 4.0, read 10:21. Check the link before you go.`);
    // Kept for an hour
    await at.answers.event({ id: "espooevents:workshop" });
    expect(at.hosts.asked).toEqual(["espoo"]);
  });

  test("cancelled, a series, ages, several prices and a sign-up are said", async () => {
    const at = await program(FRIDAY);
    expect(await at.answers.event({ id: "espooevents:off" })).toMatch(/^CANCELLED or postponed\./);
    expect(await at.answers.event({ id: "espooevents:pool1" })).toContain("One date of a series: kids_find with other days shows more of them.");
    at.hosts.cities.helsinki.push(
      eventIn("helsinki", { id: "helsinki:full", name: "Leiri", day: "2027-01-04", from: "09:00", to: "16:00", lastDay: "2027-01-08", ages: [7, 9], prices: ["100 €"], keywords: [], text: `${"sana ".repeat(500)}`, more: { enrolment_start_time: "2026-12-28T07:00:00Z", enrolment_end_time: "2027-01-01T21:59:00Z", info_url: { fi: "javascript:alert(1)" }, offers: [{ is_free: false, price: { fi: "100 €" }, description: { fi: "Lapset" } }, { is_free: true, price: null, description: { fi: "Sisarukset" } }] } }),
    );
    const text = await at.answers.event({ id: "helsinki:full" });
    expect(text).toContain("When: Monday 4 January 2027 09:00 – Friday 8 January 2027 16:00");
    expect(text).toContain('Price: "100 €" ("Lapset"); free ("Sisarukset")');
    expect(text).toContain("Ages: 7–9");
    expect(text).toContain("Sign-up: from Mon 28 Dec 09:00 until Fri 1 Jan 23:59");
    expect(text).toContain("For children: the data doesn't say so");
    expect(text).toContain("Link: none in the data");
    expect(text.length).toBeLessThan(2_600);
  });

  test("free in the data, with a price in its text: both are said", async () => {
    const at = await program(FRIDAY);
    at.hosts.cities.helsinki.push(...["Vapaa pääsy, ajelu 7€.", "Vapaa pääsy."].map((text, i) => eventIn("helsinki", { id: `helsinki:ride${i}`, name: "Ajelu", day: "2026-12-26", free: true, text })));
    expect(await at.answers.event({ id: "helsinki:ride0" })).toContain("Price: free in the data, but its text names a price: see below\n");
    expect(await at.answers.event({ id: "helsinki:ride1" })).toContain("Price: free\n");
  });

  test("a museum's own entry", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.event({ id: "ham:503" });
    expect(text).toContain('When: Saturday 2 January 2027, "12.00-13.00 ja 15.00-16.00"; Saturday 16 January 2027, "12.00-13.00 ja 15.00-16.00"');
    expect(text).toContain("Link: https://www.hamhelsinki.fi/posts/sormivarit/");
    expect(text).toContain("Data: HAM's own site, read 10:21.");
  });

  test("what somebody typed as an id is never in the storage, and only what can be one is asked for", async () => {
    const at = await program(FRIDAY);
    const names = () => at.database.all("SELECT name, value FROM kept").map((row) => `${row["name"]} ${row["value"]}`).join("\n");
    // The kinds that were seen in December 2026
    for (const id of ["helsinki:agptw7lcha", "jiiri:41afdd0e-2fec-4037-9062-39283bfc7867", "hkm:wp-1385", "hko:2-4522", "espoo_le:agpkxmmstm", "helsinki:matti-7v-kallio", "sampo:77"]) {
      const asked = at.hosts.heard.length;
      await expect(at.answers.event({ id }), id).rejects.toThrow("There's no event");
      expect(at.hosts.heard, id).toHaveLength(asked + 1);
      // Kept all the same, so that it isn't asked for twice
      await expect(at.answers.event({ id }), id).rejects.toThrow("There's no event");
      expect(at.hosts.heard, id).toHaveLength(asked + 1);
    }
    at.hosts.instead = () => ({ status: 500 });
    await expect(at.answers.event({ id: "helsinki:matti-8v" })).rejects.toThrow("answered with an error");
    expect(names()).toMatch(/^away event \w{20} /m);
    expect(names()).not.toMatch(/matti|kallio|agptw|sampo:77/i);

    const asked = at.hosts.heard.length;
    for (const id of ["helsinki:7-vuotias-Matti-Kallio", "helsinki:matti_7v", "helsinki:-7v", "helsinki:7v-", "Matti:7", `helsinki:${"a".repeat(80)}`]) await expect(at.answers.event({ id }), id).rejects.toThrow("isn't an event's id");
    expect(at.hosts.heard).toHaveLength(asked);
  });

  test("an id that isn't there, or isn't one, never becomes another address", async () => {
    const at = await program(FRIDAY);
    await expect(at.answers.event({ id: "helsinki:gone" })).rejects.toThrow("There's no event helsinki:gone any more");
    await expect(at.answers.event({ id: "ham:9" })).rejects.toThrow("no event ham:9 any more");
    const asked = at.hosts.heard.length;
    for (const id of ["", "../user/", "helsinki:a/../../user", "helsinki:a?x=1", "helsinki:a b", "Keppihevosajelua", "helsinki:%2e%2e"]) await expect(at.answers.event({ id }), id).rejects.toThrow("isn't an event's id");
    expect(at.hosts.heard).toHaveLength(asked);
  });
});

describe("venues' news", () => {
  test("each venue's posts with their dates and links, told as posts", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.news({});
    for (const name of VENUES) expect(text).toContain(`\n${name}`);
    expect(text).toContain('- Wed 23 Dec · Loma tiedekeskuksessa · "Tekemistä koko perheelle 26.12. alkaen." · https://www.heureka.fi/posts/joululoma/');
    expect(text).toContain('- Wed 23 Dec · Keksityn norpan kirje · "Kalaa on hyvin & naapurit mukavia." · ');
    expect(text).toContain("Yleisöopastus · on Sat 26 Dec 13:00 · ");
    for (const never of ["appeared first", "julkaistu sivustolla", "Lisää", "not this", "Joku Muu"]) expect(text).not.toContain(never);
    expect(text).toMatch(/A post's date isn't the day when something happens/);
    // Nobody may think that the museums' workshops are here
    expect(text).toMatch(/Ateneum and Kiasma: only their news\. Their workshops are on https:\/\/ateneum\.fi and https:\/\/kiasma\.fi, which this server doesn't read/);
    expect(text.length).toBeLessThan(5_000);
  });

  test("a venue without a post in these days gives its newest one", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.news({ venue: "Ateneum" });
    expect(text).toMatch(/Ateneum: none in the last 30 days\. Its newest:\n- 8 Jun 2026 · Kevään ohjelma · "Maaliskuussa on lasten lauantai\." · https:\/\/ateneum\.fi\/posts\/ohjelma\//);
    expect(at.hosts.asked).toEqual(["ateneum"]);
    expect(at.hosts.heard[0]!.path).toBe("/feed/");
  });

  test("the last days count today", async () => {
    const at = await program(FRIDAY);
    expect(await at.answers.news({ venue: "Kiasma", days: 2 })).toContain("none in the last 2 days");
    expect(await at.answers.news({ venue: "Kiasma", days: 3 })).toMatch(/- Wed 23 Dec · Tulevat näyttelyt/);
  });

  test("a venue that fails is named, and one alone is an error", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => (h.host === "kiasma.fi" ? { status: 403 } : h.host === "korkeasaari.fi" ? { body: "<html>" } : undefined);
    const text = await at.answers.news({});
    expect(text).toContain("Kiasma: Kiasma turned this server's request away. It's asked again after 11:21.");
    expect(text).toContain("Korkeasaari: Korkeasaari answered with something this server doesn't understand.");
    expect(text).toContain("Loma tiedekeskuksessa");
    await expect(at.answers.news({ venue: "Kiasma" })).rejects.toThrow("turned this server's request away");
  });

  test("a museum's events are read to the last page, and a page that fails is told", async () => {
    const at = await program(FRIDAY);
    at.hosts.posts.ham.push(...Array.from({ length: 120 }, (_, i) => ({ id: 1000 + i, at: "2026-10-01T09:00:00", slug: `x${i}`, title: `Lasten paja ${i}`, text: "x", dates: [{ day: "2026-12-27", from: "11:00" }] })));
    expect((await at.venues.news("HAM")).posts).toHaveLength(123);
    expect(at.hosts.asked).toEqual(["ham", "ham"]);
    const broken = await program(FRIDAY);
    broken.hosts.posts.ham = at.hosts.posts.ham;
    broken.hosts.instead = (h) => (h.path.includes("&page=2") ? "hang up" : undefined);
    expect(await broken.answers.find({ area: "Helsinki", words: "paja" })).toMatch(/NOT ALL: .*Only the newest 100 of HAM's events were read/);
    broken.hosts.instead = () => undefined;
    broken.clock.at += 601_000;
    expect((await broken.venues.news("HAM")).posts).toHaveLength(123);
  });

  test("Museot.fi's page: what's shown of an event, and a page that changed is a failure", async () => {
    const at = await program(FRIDAY);
    const text = await at.answers.event({ id: "museot:703" });
    expect(text).toContain("When: Sunday 6 December 2026 – Wednesday 6 January 2027");
    expect(text).toContain("Link: https://museot.fi/nayttelykalenteri/?nayttely_id=703");
    expect(text).toContain("Data: Museot.fi, a museum calendar, read 10:21.");
    at.hosts.museums[0]!.days = "lauantaina";
    at.clock.at += 7 * 3_600_000;
    expect(await at.answers.find({})).toContain("2 of Museot.fi's events couldn't be read.");
    at.clock.at += 7 * 3_600_000;
    at.hosts.instead = (h) => (h.host === "museot.fi" ? { body: "<html><h2>Tapahtumia lapsiperheille</h2></html>" } : undefined);
    expect(await at.answers.find({})).toContain("NOT ALL: Museot.fi answered with something this server doesn't understand.");
  });

  test("a link to another site isn't passed on", async () => {
    const at = await program(FRIDAY);
    at.hosts.instead = (h) => {
      const usual = at.hosts.usual(h);
      return { ...usual, body: usual.body!.replaceAll("https://kiasma.fi/posts/", "https://evil.example/") };
    };
    await expect(at.answers.news({ venue: "Kiasma" })).rejects.toThrow("doesn't understand");
  });

  test("answers are kept for six hours", async () => {
    const at = await program(FRIDAY);
    await at.answers.news({ venue: "Heureka" });
    at.clock.at += 6 * 3_600_000 - 1;
    await at.answers.news({ venue: "Heureka" });
    expect(at.hosts.asked).toEqual(["heureka"]);
    at.clock.at += 2;
    await at.answers.news({ venue: "Heureka" });
    expect(at.hosts.asked).toEqual(["heureka", "heureka"]);
  });
});

test("free for some and paid for others without a price: both are said", async () => {
  const at = await program(FRIDAY);
  const offers = (more: object[]) => ({ offers: more.map((o) => ({ is_free: false, price: null, description: null, info_url: null, ...o })) });
  at.hosts.cities.helsinki.push(
    eventIn("helsinki", { id: "helsinki:mixed", day: "2026-12-26", more: offers([{ is_free: true, description: { fi: "Alle 7-vuotiaat" } }, { description: { fi: "Muut" } }]) }),
    eventIn("helsinki", { id: "helsinki:unpriced", day: "2026-12-26", more: offers([{}, {}]) }),
    eventIn("helsinki", { id: "helsinki:broken", day: "2026-12-26", more: { offers: [null] } }),
  );
  expect(await at.answers.event({ id: "helsinki:mixed" })).toContain('Price: free ("Alle 7-vuotiaat"); costs something, price not given ("Muut")\n');
  expect(await at.answers.event({ id: "helsinki:unpriced" })).toContain("Price: it costs something, and the data doesn't say how much\n");
  await expect(at.answers.event({ id: "helsinki:broken" })).rejects.toThrow("couldn't be read");
});

test("an event that was deleted is gone, and the city is still asked", async () => {
  const at = await program(FRIDAY);
  at.hosts.instead = (h) => (h.path.includes("helsinki:gone") || h.path.includes("helsinki%3Agone") ? { status: 410, body: '{"detail":"Gone"}' } : undefined);
  await expect(at.answers.event({ id: "helsinki:gone" })).rejects.toThrow("There's no event helsinki:gone any more");
  expect(await at.answers.event({ id: "helsinki:sleigh" })).toContain("Keppihevosajelua");
});
