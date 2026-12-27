/** What's only this project's in its public server: the same tools and answers as a person's own, and what each source is asked for everybody. */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import about from "../../../public.json" with { type: "json" };
import { Answers } from "../../../src/answers.ts";
import { COURSES_KEPT } from "../../../src/data/courses.ts";
import { Gate, HOUR } from "../../../src/data/gate.ts";
import { SERVICES } from "../../../src/data/readers.ts";
import { points } from "../../../src/points.ts";
import { atMost, KEPT } from "../../../src/public/own.ts";
import { ESPOO } from "../../emulator/hosts.ts";
import type { Show } from "../../emulator/places.ts";
import { eventIn } from "../../emulator/samples.ts";
import { call, computer } from "../../support/computer.ts";
import { publicServer } from "../../support/public.ts";
import { answerOf, QUESTIONS, SATURDAY, SUNDAY, WEEKEND } from "../../support/questions.ts";
import { later, program } from "../../support/setup.ts";

const [ONE, OTHER, THIRD] = ["192.0.2.1", "198.51.100.7", "203.0.113.9"];
const [HELSINKI] = SERVICES;

test("has the same tools as a person's own server, gives the same answers, and asks for the same", async () => {
  const [here, at] = [await computer(), await publicServer()];
  const [mine, theirs] = [await here.assistant(), await at.assistant()];
  expect((await theirs.listTools()).tools).toEqual((await mine.listTools()).tools);
  expect(theirs.getInstructions()).toBe(mine.getInstructions());
  for (const [name, args] of QUESTIONS) {
    const [a, b] = await Promise.all([answerOf(mine, name, args), answerOf(theirs, name, args)]);
    // But not when it was read: that would say when somebody else has asked for it
    const untimed = b.text.map((text) => text.replace(/at most (?:an hour|\d+ hours) old/i, (said) => (said.startsWith("A") ? "Read" : "read")));
    expect(untimed.join() === b.text.join()).toBe(b.isError);
    expect({ ...b, text: untimed }).toEqual(a);
  }
  const heard = (hosts: typeof at.hosts) => hosts.heard.map((h) => `${h.method} ${h.host}${h.path} ${h.headers["user-agent"]} ${h.headers["accept"]}`).sort();
  expect(heard(at.hosts)).toEqual(heard(here.hosts));
});

test("an answer is the same whether somebody has asked for it before or not, and says how old it can be", async () => {
  const FRIDAY = "2026-12-25T10:21:00+02:00";
  const asked: [question: (a: Answers) => Promise<string>, says: string][] = [
    [(a) => a.find({ area: "Kallio" }), "At most an hour old."],
    [(a) => a.find({}), "At most 6 hours old."],
    [(a) => a.event({ id: "espooevents:workshop" }), ", at most an hour old."],
    [(a) => a.event({ id: "ham:501" }), ", at most 6 hours old."],
    [(a) => a.hobbies({ area: "Espoo" }), ", at most an hour old."],
    [(a) => a.hobbies({}), ", at most 12 hours old."],
    [(a) => a.news({ venue: "Kiasma" }), ", at most 6 hours old."],
    [(a) => a.news({}), ", at most 6 hours old."],
    [(a) => a.places({ area: "Tapiola", kind: "youth_centre" }), ", at most an hour old."],
  ];
  for (const [question, says] of asked) {
    const [first, second] = [await program(FRIDAY), await program(FRIDAY)];
    const at = (it: typeof first) => new Answers(it, () => it.clock.at, atMost);
    const before = await question(at(first));
    for (const it of [first, second]) it.clock.at += 40 * 60_000;
    process.env["FAKE_HOSTS"] = second.hosts.url;
    expect(await question(at(first))).toBe(await question(at(second)));
    expect(before).toContain(says);
    expect(before).not.toMatch(/read \d/i);
  }
});

test("what's said of how old something can be is true", async () => {
  const at = await program("2026-12-25T10:21:00+02:00");
  const START = at.clock.at;
  const days = { from: "2026-12-26", to: "2026-12-27" };
  const all: [name: string, hours: number, read: () => Promise<{ at: number }>][] = [
    ...at.readers.map((r): [string, number, () => Promise<{ at: number }>] => [r.credit, r.hours, () => r.find(days)]),
    ["news", 6, () => at.venues.news("Kiasma")],
    ["courses", COURSES_KEPT, () => at.courses(days.from)],
    ["places", 1, () => at.nearby.near(points()[0]!, "library")],
  ];
  const oldest = new Map<string, number>();
  for (; at.clock.at < START + 26 * HOUR; at.clock.at += 20 * 60_000) for (const [name, , read] of all) oldest.set(name, Math.max(oldest.get(name) ?? 0, at.clock.at - (await read()).at));
  // Neither older than that, nor much younger
  for (const [name, hours] of all) expect([name, oldest.get(name)!]).toEqual([name, hours * HOUR - 20 * 60_000]);
  // public.json says the same
  expect([at.readers.filter((r) => r.credit.includes("CC BY")).map((r) => r.hours), Math.max(...at.readers.map((r) => r.hours)), COURSES_KEPT]).toEqual([[1, 1], 6, 12]);
  expect(about.limits.en).toMatch(/ of the cities' events is up to an hour old, of courses up to 12 hours, and of everything else up to 6\.$/);
  expect(about.limits.fi).toMatch(/ kaupunkien tapahtumista ovat enintään tunnin vanhoja, kursseista enintään 12 tunnin ja muista enintään 6 tunnin\.$/);
});

// Their robots.txt closes the rest. public.json says so
test("Ateneum and Kiasma are asked for their feed only, when somebody asks for news, and once for everybody", async () => {
  const at = await publicServer();
  const asked = () => at.hosts.heard.filter((h) => /ateneum|kiasma/.test(h.host)).map((h) => h.host + h.path);
  const clients = await Promise.all([ONE, OTHER, THIRD].map((from) => at.assistant(from)));
  for (const [name, args] of QUESTIONS) if (name !== "venue_news") await call(clients[0]!, name, args);
  for (const path of ["/", "/mcp/server-card"]) await (await at.get(path)).text();
  await clients[0]!.callTool({ name: about.check.tool, arguments: about.check.arguments });
  expect(asked()).toEqual([]);
  const news = await Promise.all(clients.map((client) => call(client, "venue_news", { days: 365 })));
  await at.evict();
  news.push(await call(await at.assistant(OTHER), "venue_news", { venue: "Ateneum", days: 1 }));
  for (const text of news) expect(text).toMatch(/^Ateneum:/m);
  expect(asked().sort()).toEqual(["ateneum.fi/feed/", "kiasma.fi/feed/"]);
  for (const name of ["Ateneum", "Kiasma"]) {
    const { covers, licence } = about.sources.find((s) => s.name === name)!;
    expect([covers.en, licence.en]).toEqual(["News", expect.stringMatching(/No licence was found, .*robots\.txt closes it to programs that it doesn't name\. Only the news feed is read, and only when an assistant asks for news/)]);
  }
});

test("a source without shares is asked for the same, whatever anybody asks, and the others aren't", async () => {
  const spy = vi.spyOn(Gate.prototype, "ask");
  later(() => spy.mockRestore());
  const FRIDAY = "2026-12-25T10:21:00+02:00";
  const questions: ((a: Answers) => Promise<string>)[] = [
    (a) => a.find({}),
    (a) => a.find({ from: "2027-01-04", to: "2027-02-01", age: 3, words: "nukke", page: 1 }),
    (a) => a.find({ from: "2028-11-05", area: "Vantaa", freeOnly: true }),
    (a) => a.find({ when: "today", area: "Helsinki" }),
    (a) => a.news({ days: 90 }),
    (a) => a.news({ days: 1 }),
    (a) => a.hobbies({ area: "Kallio" }),
    (a) => a.places({ area: "Kallio" }),
    (a) => a.places({ area: "Tapiola", kind: "library", day: "2026-12-28" }),
  ];
  // And all about an event of each, also about one that somebody made up
  const open = async () => {
    const at = await program(FRIDAY);
    const show: Show = { name: "Kettu ja kuu", day: "2026-12-26", days: "26.12.2026", from: "13:00", to: "14:00", text: "Koko perheen esitys lapsille. För hela familjen.", age: "3+", slug: "kettu/1" };
    const { heureka, ...stages } = at.hosts.places;
    for (const [name, shows] of Object.entries(stages)) shows.push({ ...show, name: `Kettu ${name}`, ...(name === "netticket" && { place: "Teatteri Vantaa" }) });
    heureka.shows.push({ name: "Rottakoris", from: "2026-12-01", to: "2027-01-31", times: { 0: ["12.00"], 5: ["12.00"], 6: ["12.00"] } });
    return at;
  };
  const { answers, readers } = await open();
  const ids = new Map((await Promise.all(["Helsinki", "Espoo", "Vantaa"].map((area) => answers.find({ area })))).flatMap((text) => [...text.matchAll(/ ([a-z]+):[\w-]+$/gm)]).map((m) => [m[1]!, m[0].trim()]));
  expect([...ids.keys()].sort()).toEqual(readers.map((r) => r.prefixes[0] ?? "helsinki").sort());
  for (const [prefix, id] of ids) for (const one of [id, `${prefix}:made-up`, `${prefix}:123`]) questions.push((a) => a.event({ id: one }));

  const asked = new Map<string, Set<string>>();
  for (const question of questions) {
    const at = await open();
    spy.mockClear();
    await question(at.answers).catch(() => undefined);
    for (const [id, all] of Map.groupBy(spy.mock.calls, ([service]) => service.id)) asked.set(id, (asked.get(id) ?? new Set()).add(all.map(([, url]) => url).sort().join(" ")));
  }
  for (const { id, alike } of SERVICES) expect([id, asked.get(id)!.size > 1]).toEqual([id, !alike]);
});

test("one caller leaves a part of a city's service for the others, also after the server has ended, and what it lacks isn't what they get", async () => {
  const at = await publicServer();
  at.hosts.cities.helsinki.push(...Array.from({ length: 150 }, (_, i) => eventIn("helsinki", { name: `Paja ${i}`, day: SATURDAY, from: "10:00", to: "11:00" })));
  let greedy = await at.assistant(ONE);
  // Its last request but one: the first page of a search, and not the second one
  for (let i = 0; i < HELSINKI!.most / 2 - 1; i++) expect(await call(greedy, "event", { id: `helsinki:none${i}` })).toContain("There's no event");
  const none = "Helsinki's event service is asked at most 60 times an hour. Your assistant's internet address, and addresses counted together with yours, have used their share, and the rest is for others. Ask again after ";
  const part = await call(greedy, "find", { ...WEEKEND, area: "Kallio" });
  expect(part).toContain(none);
  expect(part).toContain("NOT ALL: Only 100 of ");
  await at.evict();
  greedy = await at.assistant(ONE);
  expect(await call(greedy, "event", { id: "helsinki:story" })).toContain(none);

  const other = await at.assistant(OTHER);
  const whole = await call(other, "find", { ...WEEKEND, area: "Kallio" });
  expect(whole).not.toContain("NOT ALL");
  expect(whole).toContain("Page 1 of 8.");
  expect(await call(other, "event", { id: "helsinki:story" })).toContain("Satutunti");
  // What somebody has asked for already is there for everyone, and so are the other sources
  expect(await call(greedy, "find", { ...WEEKEND, area: "Kallio" })).toBe(whole);
  expect(await call(greedy, "event", { id: "helsinki:story" })).toContain("Satutunti");
  expect(await call(greedy, "find", { ...WEEKEND, area: "Espoo" })).toContain("Vesirata");
});

test("what's kept shows days, events and places, and nothing else of a question, as SECURITY.md says", async () => {
  const at = await publicServer();
  const client = await at.assistant();
  for (const [name, args] of QUESTIONS) await call(client, name, args);
  await call(client, "find", { ...WEEKEND, words: "lohikäärmesaari", age: 7, area: "Lauttasaari" });
  await call(client, "hobbies", { words: "lohikäärmesaari", age: 7, area: "Lauttasaari" });
  await call(client, "places", { area: "Lauttasaari" });
  for (const id of ["helsinki:7v-matti-lauttasaari", "sampo:77", "helsinki:7-vuotias-Matti-Kallio"]) await call(client, "event", { id });
  // Without Espoo's own service, Helsinki's copies
  at.hosts.instead = (h) => (h.host === ESPOO ? { status: 500 } : undefined);
  await call(client, "find", { from: "2027-01-04", area: "Espoo" });
  at.hosts.instead = () => ({ status: 500 });
  await call(client, "event", { id: "helsinki:7v-anna-lauttasaari" });
  await call(client, "find", { from: SUNDAY });
  await at.mf.dispose();
  const file = readdirSync(at.folder, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".sqlite")).map((f) => new DatabaseSync(join(at.folder, f))).find((db) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'kept'").get())!;
  const rows = file.prepare("SELECT name, value FROM kept").all().map((row) => [String(row["name"]), String(row["value"])] as const);
  file.close();
  const [day, id] = ["\\d{4}-\\d\\d-\\d\\d", "[a-z]+"];
  const shapes = [`events ${id}( ${day} ${day})?`, `copies helsinki ${day} ${day}`, `courses helsinki ${day}`, "(places|hours|event) \\w{20}", `news ${id}`, "museot", `page ${id}(:\\S+)?`, `times asked ${id}( by \\d\\d?)?`, `trouble ${id}`].map((s) => new RegExp(`^(away )?${s}$`));
  shapes.push(/^away [a-z]+$/);
  for (const [name] of rows) expect(shapes.some((shape) => shape.test(name)), name).toBe(true);
  const saved = rows.flat().join("\n");
  expect(saved).toContain(`events helsinki ${SATURDAY} ${SUNDAY}`);
  for (const never of [/lohik/i, /lauttasaari/i, /tapiola/i, /matti|anna-/i, /sampo:77/]) expect(saved).not.toMatch(never);
});

test("the page says what that shows, what it never does, and what others can tell", () => {
  const says = { en: [/which days/, /which events they opened/, /whose news/, /what kind of places .* near which district/, /never shows a child's age or the words/, /comes faster, so others can sometimes tell .* not who/], fi: [/mistä päivistä/, /mitä tapahtumia on avattu/, /minkä paikkojen uutisia/, /millaisia paikkoja minkäkin kaupunginosan läheltä/, /Lapsen ikää tai hakusanoja niistä ei näy koskaan/, /nopeammin, joten muut voivat joskus päätellä.*eivät sitä, kuka/] };
  for (const l of ["en", "fi"] as const) for (const said of says[l]) expect(KEPT[l]).toMatch(said);
});
