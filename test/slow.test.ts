/** Services that are slow, silent or in trouble, in time that the test moves: how long a question lasts, and what rests after a failure. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Answers } from "../src/answers.ts";
import { type Alone, END, Gate, oneQuestion, PATIENCE } from "../src/data/gate.ts";
import { sourcesOver } from "../src/data/readers.ts";
import { askingFor, turns } from "../src/public/sharing.ts";
import { type Answer, NoAnswer, type Send } from "../src/data/send.ts";
import { Tell } from "../src/tell.ts";
import { addDays, dateOf, momentAt } from "../src/when.ts";
import { ESPOO, FakeHosts, HELSINKI, type Instead } from "./emulator/hosts.ts";
import { type Show } from "./emulator/places.ts";
import { eventIn } from "./emulator/samples.ts";
import { memory } from "./support/setup.ts";

const FRIDAY = "2026-12-25T10:21:00+02:00";
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const QUICK = 50;

beforeEach(() => void vi.useFakeTimers({ now: Date.parse(FRIDAY), toFake: ["Date", "setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const queues = (): Alone => {
  const last = new Map<string, Promise<unknown>>();
  return (name, run) => {
    const next = (last.get(name) ?? Promise.resolve()).then(run);
    last.set(name, next.catch(() => undefined));
    return next;
  };
};

/** The whole program, over hosts that answer after so many milliseconds. Never is a silent one */
function program({ after = () => QUICK, instead = () => undefined, alone = queues() }: { after?: (host: string, path: string) => number; instead?: (host: string, path: string) => Instead | undefined; alone?: Alone } = {}) {
  const at = { after, instead };
  const hosts = new FakeHosts(Date.now());
  const heard: { host: string; path: string; at: number }[] = [];
  let [now, most] = [0, 0];
  const start = Date.now();
  const send: Send = async (url, { ms }): Promise<Answer> => {
    const { host, pathname, search } = new URL(url);
    const path = pathname + search;
    heard.push({ host, path, at: Date.now() - start });
    const wait = at.after(host, path);
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, Math.min(wait, ms)));
    now--;
    if (wait > ms) throw new NoAnswer();
    const { status = 200, headers = {}, body = "" } = at.instead(host, path) ?? hosts.usual({ host, path, method: "GET" });
    return { status, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), body };
  };
  const { kept } = memory(Date.now);
  const answers = new Answers(sourcesOver(new Gate(kept, send, alone)));
  /** As an assistant asks: what it hears, and after how long */
  const ask = async (run: (a: Answers) => Promise<string>) => {
    const from = Date.now();
    const text = await oneQuestion(() => run(answers)).catch((err: unknown) => String(err));
    return { text, took: Date.now() - from };
  };
  /** Each by another caller, one every so many milliseconds, until the last one has its answer */
  const every = async (ms: number, runs: ((a: Answers) => Promise<string>)[]) => {
    const asked = Promise.all(runs.map(async (run, i) => {
      if (ms) await new Promise((r) => setTimeout(r, i * ms));
      return askingFor(`caller ${i}`, () => ask(run));
    }));
    await vi.runAllTimersAsync();
    return asked;
  };
  const all = (...runs: ((a: Answers) => Promise<string>)[]) => every(0, runs);
  return Object.assign(at, { hosts, heard, kept, every, all, most: () => most });
}
/** Questions about different days, so none of them waits for another one's answer */
const different = (n: number, area?: string) => Array.from({ length: n }, (_, i) => (a: Answers) => a.find({ from: addDays("2027-01-04", i), area }));

describe("no question lasts longer than 45 seconds", () => {
  test.each([
    [8, 19.9, 0],
    [8, 9, 0],
    [20, 19.9, 3],
    [20, 9, 2],
    [20, Infinity, 5],
  ])("in the public server: %i callers, a city that takes %d seconds, and a caller every %d", async (n, takes, apart) => {
    const at = program({ after: (host) => (host === HELSINKI ? takes * SECOND : QUICK), alone: turns() });
    const answers = await at.every(apart * SECOND, different(n));
    for (const { took } of answers) expect(took).toBeLessThanOrEqual(END);
    // One after another, also here
    const asked = at.heard.filter((h) => h.host === HELSINKI).map((h) => h.at);
    for (const [i, t] of asked.entries()) if (i) expect(t - asked[i - 1]!).toBeGreaterThanOrEqual(Math.min(takes * SECOND, 20 * SECOND));
    expect(asked.length).toBeGreaterThan(0);
  });

  test.each([
    ["Helsinki's service takes 9 seconds", 8, { after: (host: string) => (host === HELSINKI ? 9 * SECOND : QUICK) }],
    ["every service takes 9 seconds", 8, { after: () => 9 * SECOND }],
    ["Helsinki's service is silent", 12, { after: (host: string) => (host === HELSINKI ? Infinity : QUICK) }],
    ["every service is silent", 1, { after: () => Infinity }],
    ["every service is silent", 3, { after: () => Infinity }],
    ["every service is silent", 12, { after: () => Infinity }],
  ])("%s, and %i ask at once", async (_, n, how) => {
    const at = program(how);
    const answers = await at.all(...different(n));
    for (const { took } of answers) expect(took).toBeLessThanOrEqual(END);
    // Nothing is asked for that nobody waits for any more
    for (const h of at.heard) expect(h.at).toBeLessThan(PATIENCE);
  });

  test("whoever waited in vain hears why, with what the others gave, and gets it all a little later", async () => {
    const at = program({ after: (host) => (host === HELSINKI ? 9 * SECOND : QUICK) });
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Pulkkapäivä", day: "2027-01-11", from: "10:00", to: "11:00" }));
    at.hosts.cities.helsinki.push(...Array.from({ length: 8 }, (_, i) => eventIn("helsinki", { name: `Hiihtopäivä ${i}`, day: addDays("2027-01-04", i), from: "10:00", to: "11:00" })));
    const answers = await at.all(...different(8));
    expect(answers[0]!.text).not.toContain("NOT ALL");
    const { text, took } = answers[7]!;
    expect(took).toBeGreaterThanOrEqual(PATIENCE);
    expect(took).toBeLessThanOrEqual(END);
    expect(text).toContain("NOT ALL: Helsinki's event service couldn't be asked in time: it's slow now, or others are waiting for it too. Ask again in a minute.");
    expect(text).toContain("Pulkkapäivä");
    expect(text).not.toContain("Hiihtopäivä 7");
    const [again] = await at.all(different(8)[7]!);
    expect(again!.text).toContain("Hiihtopäivä 7");
    expect(again!.text).not.toContain("NOT ALL");
  });

  test("whoever waited in vain hears the service's own reason when there's one by then", async () => {
    // On a computer another assistant's process can be the one that asks
    const at = program({ alone: (name, run) => (name === "espoo" ? new Promise(() => undefined) : run()) });
    setTimeout(() => at.kept.put("away espoo", { why: "Espoo's event service didn't answer. It's asked again after 10:33." }, 10 * MINUTE), 40 * SECOND);
    const [answer] = await at.all((a) => a.find({ area: "Espoo" }));
    expect(answer!.took).toBe(END);
    expect(answer!.text).toContain("NOT ALL: Espoo's event service didn't answer. It's asked again after 10:33.");
    expect(answer!.text).not.toContain("couldn't be asked in time");
  });

  test("whoever gets a part, because there was no time for the rest, hears when that's asked for", async () => {
    // Two pages of the first search, and then no time for the second one
    const at = program({ after: (host) => (host === HELSINKI ? 19 * SECOND : QUICK) });
    at.hosts.cities.helsinki.push(...Array.from({ length: 150 }, (_, i) => eventIn("helsinki", { name: `Hiihtopäivä ${i}`, day: "2027-01-04", from: "10:00", to: "11:00" })));
    const [day] = different(1, "Kallio") as [(a: Answers) => Promise<string>];
    const [part] = await at.all(day);
    expect(part!.text).toMatch(/Found 150 .*NOT ALL: Only events with a children's keyword are here, .* Ask again after 10:33\./s);
    at.after = () => QUICK;
    // Until then it's the same for everybody
    vi.advanceTimersByTime(9 * MINUTE);
    expect((await at.all(day))[0]!.text).toBe(part!.text);
    vi.setSystemTime(Date.parse("2026-12-25T10:33:00+02:00"));
    expect((await at.all(day))[0]!.text).not.toContain("NOT ALL");
  });

  test("the time is a question's own, also when newer ones are before it in the queue", async () => {
    // Espoo's silence costs 25 seconds, and the copies are Helsinki's, which others have asked by then
    const at = program({ after: (host) => (host === ESPOO ? Infinity : host === HELSINKI ? 19 * SECOND : QUICK), alone: turns() });
    const [first] = await at.every(24 * SECOND, [(a) => a.find({ area: "Espoo" }), ...different(2, "Kallio")]);
    expect(first!.took).toBeLessThanOrEqual(END);
    expect(first!.text).toContain("Espoo's event service didn't answer.");
  });

  test("an answer that comes too late for its question is there for the next one", async () => {
    const at = program({ after: (host) => (host === HELSINKI ? 24 * SECOND : QUICK) });
    const [day] = different(1, "Kallio") as [(a: Answers) => Promise<string>];
    const [first] = await at.all(day);
    expect(first!.took).toBe(END);
    expect(first!.text).toContain("couldn't be asked in time");
    const asked = at.heard.length;
    const [again] = await at.all(day);
    expect(again!.text).toContain("Found 0 on this day");
    expect(again!.took).toBe(0);
    expect(at.heard).toHaveLength(asked);
  });

  test("whoever still waits gets what another one has brought meanwhile", async () => {
    const at = program({ after: (host) => (host === HELSINKI ? 19 * SECOND : QUICK) });
    at.hosts.cities.helsinki.push(eventIn("helsinki", { name: "Hiihtopäivä", day: "2027-01-05", from: "10:00", to: "11:00" }));
    // 38 seconds for the two searches: too late to ask by itself
    const [first, second] = await at.all(...Array.from({ length: 2 }, () => (a: Answers) => a.find({ from: "2027-01-05", area: "Kallio" })));
    expect(second).toEqual(first);
    expect(second!.took).toBeGreaterThan(PATIENCE);
    expect(second!.text).not.toContain("NOT ALL");
    expect(second!.text).toContain("Found 1 on this day");
  });

  test("the hobbies, 8 pages of 9 seconds: what was read in time, and how many there are", async () => {
    const at = program({ after: () => 9 * SECOND });
    at.hosts.cities.helsinki.push(...Array.from({ length: 767 }, (_, i) => eventIn("helsinki", { name: `Kerho ${i}`, day: "2027-01-15", from: "17:00", to: "18:00", lastDay: "2027-05-01", more: { type_id: "Course" } })));
    const [one] = await at.all((a) => a.hobbies({ area: "Helsinki" }));
    expect(one!.took).toBeLessThanOrEqual(END);
    expect(one!.text).toContain("Only 400 of 770 courses were read: Helsinki's event service couldn't be asked in time");
  });

  test("Espoo is silent: Helsinki's copies of its events are still asked for", async () => {
    const at = program({ after: (host) => (host === ESPOO ? Infinity : 2 * SECOND) });
    const [one] = await at.all((a) => a.find({ area: "Espoo" }));
    expect(one!.text).toContain("Helsinki's copies of Espoo's events are here instead");
    expect(one!.took).toBeLessThanOrEqual(END);
  });
});

test("why something is missing is told to its end", async () => {
  const at = program();
  at.kept.allow = () => {
    throw new Tell(`${"What a long reason. ".repeat(12)}Ask again after 11:21.`);
  };
  const first = at.kept.allow;
  for (const run of [(a: Answers) => a.find({ area: "Kallio" }), (a: Answers) => a.hobbies({ area: "Helsinki" })]) {
    let left = 1;
    at.kept.allow = (...limits) => (left-- > 0 ? { ok: true } : first(...limits));
    at.hosts.cities.helsinki.push(...Array.from({ length: 101 }, (_, i) => eventIn("helsinki", { name: `Kerho ${i}`, day: "2027-01-15", from: "17:00", to: "18:00", more: { type_id: "Course" } })));
    const [one] = await at.all(run);
    expect(one!.text.split("\n")[1]).toMatch(/^NOT ALL: Only .*Ask again after 11:21\./);
  }
});

describe("answers that are waited for at once", () => {
  test("are six for one question: one that never comes holds up nobody else's", async () => {
    const one = program({ after: () => SECOND });
    await one.all((a) => a.find({}));
    expect(one.most()).toBe(6);
    // Cloudflare counts them for each request that came in
    const silent = ["cirko.fi", "merkkiin.fi", "ilmailumuseo.fi", "teatterimuseo.fi", "hurjaruuth.fi", "www.netticket.fi", "svenskateatern.fi"];
    const at = program({ after: (host) => (silent.includes(host) ? Infinity : QUICK) });
    const [, news] = await at.all((a) => a.find({}), (a) => a.news({ venue: "Korkeasaari" }));
    expect(news!.took).toBeLessThan(SECOND);
  });
});

describe("after a failure", () => {
  const asked = (at: ReturnType<typeof program>, host: string) => at.heard.filter((h) => h.host === host).length;

  test("what failed isn't asked for again for ten minutes, and everything else is", async () => {
    const at = program({ instead: (host, path) => (host === ESPOO && path.includes("start=2027-01-04") ? { status: 500 } : undefined) });
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Pulkkapäivä", day: "2027-01-05", from: "10:00", to: "11:00" }));
    const [bad, good] = different(2, "Espoo") as [(a: Answers) => Promise<string>, (a: Answers) => Promise<string>];
    expect((await at.all(bad))[0]!.text).toContain("NOT ALL: Espoo's event service answered with an error (500). It's asked again after 10:32.");
    const once = asked(at, ESPOO);
    const [, fine] = await at.all(bad, good);
    expect(fine!.text).toContain("Pulkkapäivä");
    expect(fine!.text).not.toContain("NOT ALL");
    expect(asked(at, ESPOO)).toBe(once + 1);
    vi.advanceTimersByTime(9 * MINUTE);
    await at.all(bad);
    expect(asked(at, ESPOO)).toBe(once + 1);
    vi.advanceTimersByTime(MINUTE + SECOND);
    await at.all(bad);
    expect(asked(at, ESPOO)).toBe(once + 2);
  });

  /** Six of the thirty ask within the two minutes of a rest. Six hours of rounds of twelve minutes. In each, what fails, and then a good day of its own that somebody else asks for: how many of them lack Helsinki */
  const without = async (at: ReturnType<typeof program>, bad: (round: number) => ((a: Answers) => Promise<string>)[]) => {
    const start = Date.now();
    let lacking = 0;
    for (let round = 0; round < 30; round++) {
      vi.setSystemTime(start + round * 12 * MINUTE);
      for (const ask of bad(round)) expect((await at.all(ask))[0]!.text).toMatch(/answered with an error/);
      vi.setSystemTime(start + (round * 12 + 1 + ((round * 3) % 11)) * MINUTE);
      const [good] = await at.all((a) => a.find({ from: addDays("2027-03-01", round), area: "Kallio" }));
      if (/NOT ALL|Nothing could be/.test(good!.text)) lacking++;
    }
    return lacking;
  };

  test("a month whose last page fails takes nearly nothing from those who ask for other days", async () => {
    const at = program({ instead: (host, path) => (host === HELSINKI && path.includes("end=2027-01-31") && path.includes("&page=4") ? { status: 500 } : undefined) });
    // Both searches have four pages
    at.hosts.cities.helsinki.push(...many(350, eventIn("helsinki", { name: "Lapsiperheiden paja", day: "2027-01-04", from: "10:00", to: "11:00" })), eventIn("helsinki", { name: "Kevään näyttely", day: "2027-03-01", lastDay: "2027-04-30" }));
    expect(await without(at, () => [(a) => a.find({ from: "2027-01-01", to: "2027-01-31", area: "Kallio" })])).toBeLessThanOrEqual(6);
  });

  test("nor does a day that fails in every question that it's a part of", async () => {
    const at = program({ instead: (host, path) => {
      const [, from, to] = /start=([\d-]+)&end=([\d-]+)/.exec(path) ?? [];
      return host === HELSINKI && from! <= "2027-01-20" && to! >= "2027-01-20" ? { status: 500 } : undefined;
    } });
    at.hosts.cities.helsinki.push(eventIn("helsinki", { name: "Kevään näyttely", day: "2027-03-01", lastDay: "2027-04-30" }));
    const about = (from: number, to: number) => (a: Answers) => a.find({ from: addDays("2027-01-20", -from), to: addDays("2027-01-20", to), area: "Kallio" });
    expect(await without(at, (round) => [about(round % 6, 1 + (round % 5)), about(round % 6, 7 + (round % 5))])).toBeLessThanOrEqual(6);
  });

  test.each([[ESPOO, 2, "Espoo", "Pulkkapäivä"], ["www.hamhelsinki.fi", 5, "HAM", "Yleisöopastus"], ["korkeasaari.fi", 10, "Korkeasaari", "Keksityn"]] as const)("one request without an answer: %s is back after %i minutes, and that's what it says", async (host, minutes, name, shown) => {
    const at = program({ after: (h) => (h === host ? Infinity : QUICK) });
    at.hosts.cities.espoo.push(eventIn("espoo", { name: "Pulkkapäivä", day: "2027-01-05", from: "10:00", to: "11:00" }));
    const ask = (day: string) => (a: Answers) => (name === "Espoo" ? a.find({ from: day, area: "Espoo" }) : a.news({ venue: name }));
    const { text } = (await at.all(ask("2027-01-04")))[0]!;
    const failed = Date.now();
    at.after = () => QUICK;
    const told = momentAt(dateOf(failed), /asked again after (\d\d:\d\d)/.exec(text)![1]!)!;
    expect(told - failed).toBeGreaterThanOrEqual(minutes * MINUTE);
    expect(told - failed).toBeLessThan((minutes + 1) * MINUTE);
    vi.setSystemTime(failed + minutes * MINUTE - SECOND);
    expect((await at.all(ask("2027-01-05")))[0]!.text).toContain("didn't answer");
    vi.setSystemTime(failed + minutes * MINUTE + SECOND);
    expect((await at.all(ask("2027-01-05")))[0]!.text).toContain(shown);
  });

  test("whoever waits for the same hears it too, and doesn't ask again", async () => {
    const at = program({ instead: (host, path) => (host === ESPOO && path.includes("start=2027-01-04") ? { status: 500 } : undefined) });
    const [bad, good] = different(2, "Espoo") as [(a: Answers) => Promise<string>, (a: Answers) => Promise<string>];
    const [one, two, other] = await at.all(bad, bad, good);
    expect(two!.text).toBe(one!.text);
    expect(two!.text).toContain("NOT ALL: Espoo's event service answered with an error (500).");
    expect(other!.text).not.toContain("NOT ALL");
    expect(asked(at, ESPOO)).toBe(2);
  });

  test("a second question that fails is the service's own trouble, and it's left alone", async () => {
    const at = program({ instead: (host) => (host === ESPOO ? { body: "<html>" } : undefined) });
    await at.all(...different(5, "Espoo"));
    expect(asked(at, ESPOO)).toBe(2);
  });

  test("two failures some minutes apart are each about what was asked", async () => {
    const at = program({ instead: (host, path) => (host === ESPOO && /start=2027-01-0[45]/.test(path) ? { status: 500 } : undefined) });
    const [one, two, good] = different(3, "Espoo") as ((a: Answers) => Promise<string>)[];
    await at.all(one!);
    vi.advanceTimersByTime(2 * MINUTE + SECOND);
    expect((await at.all(two!))[0]!.text).toContain("answered with an error (500)");
    expect((await at.all(good!))[0]!.text).not.toContain("(500)");
  });

  test("silence is that at once: the next one would wait as long", async () => {
    const at = program({ after: (host) => (host === ESPOO ? Infinity : QUICK) });
    await at.all(...different(5, "Espoo"));
    expect(asked(at, ESPOO)).toBe(1);
  });

  test("an event whose id somebody made up closes nothing, whatever the service says about it", async () => {
    const at = program({ instead: (_, path) => (/\/event\/\w+:x|\/events\/[12]$/.test(path) ? { status: 500 } : /\/event\/\w+:y|\/events\/[34]$/.test(path) ? { body: "<html>" } : undefined) });
    for (const prefix of ["helsinki", "other", "espooevents", "sampo"]) for (const id of prefix === "sampo" ? [1, 2, 3, 4] : ["x1", "x2", "y1", "y2"]) expect((await at.all((a) => a.event({ id: `${prefix}:${id}` })))[0]!.text).toMatch(/answered with/);
    at.instead = () => undefined;
    const [all] = await at.all((a) => a.find({}));
    expect(all!.text).not.toContain("NOT ALL");
  });

  const SAMPO = "nukketeatterisampo.fi";
  test.each([
    [ESPOO, "Espoo", "espooevents:x1"],
    [SAMPO, "Helsinki", "sampo:1"],
  ])("nor does it count as the first of two failures at %s, or as the second one", async (host, area, id) => {
    const [bad, good] = different(2, area) as [(a: Answers) => Promise<string>, (a: Answers) => Promise<string>];
    const event = (a: Answers): Promise<string> => a.event({ id });
    for (const wrong of [{ status: 500 }, { body: "<html>" }]) for (const both of [[event, bad], [bad, event]]) {
      const at = program({ instead: (h, path) => (h === host && /2027-01-04|:x1|\/events\/1$/.test(path) ? wrong : undefined) });
      at.hosts.cities.espoo.push(eventIn("espoo", { name: "Pulkkapäivä", day: "2027-01-05", from: "10:00", to: "11:00" }));
      at.hosts.places.sampo.push({ name: "Pulkkapäivä", day: "2027-01-05", from: "10:00" });
      for (const ask of both) expect((await at.all(ask))[0]!.text).toMatch(/answered with/);
      const [fine] = await at.all(good);
      expect(fine!.text).toContain("Pulkkapäivä");
      expect(fine!.text).not.toContain("NOT ALL");
    }
  });

  test("what one assistant has no more requests for isn't what the next one gets", async () => {
    const at = program();
    at.hosts.cities.espoo.push(...Array.from({ length: 150 }, (_, i) => eventIn("espoo", { name: `Paja ${i}`, day: "2027-01-04", from: "10:00", to: "11:00" })));
    const allow = at.kept.allow.bind(at.kept);
    let left = 1;
    at.kept.allow = (...limits) => {
      if (limits.some((l) => l.what === "asked espoo") && !left--) throw new Tell("You have used your share.");
      return allow(...limits);
    };
    const [day] = different(1, "Espoo") as [(a: Answers) => Promise<string>];
    expect((await at.all(day))[0]!.text).toMatch(/NOT ALL: Only 100 of \d+ events were read: You have used your share\./);
    at.kept.allow = allow;
    expect((await at.all(day))[0]!.text).not.toContain("NOT ALL");
  });

  test("what the version before had written down still holds", async () => {
    const at = program();
    at.kept.put("away espoo", { why: "Espoo's event service didn't answer. It's asked again after 10:23." }, 2 * MINUTE);
    expect((await at.all((a) => a.find({ area: "Espoo" })))[0]!.text).toContain("NOT ALL: Espoo's event service didn't answer. It's asked again after 10:23.");
    expect(asked(at, ESPOO)).toBe(0);
  });
});

/** Everything that comes in several requests: one after another, or one instead of another */
const PARTS: { what: string; hosts: string[]; ask: (a: Answers) => Promise<string>; fill?: (hosts: FakeHosts) => void; last: RegExp; shows?: string }[] = [
  { what: "HAM's list", hosts: ["www.hamhelsinki.fi"], ask: (a) => a.news({ venue: "HAM" }), fill: ({ posts }) => void posts.ham.push(...many(350, posts.ham[1]!)), last: /&page=4/, shows: "Yleisöopastus" },
  { what: "Amos Rex's list", hosts: ["amosrex.fi"], ask: (a) => a.news({ venue: "Amos Rex" }), fill: ({ posts }) => void posts.amosrex.push(...many(170, posts.amosrex[1]!)), last: /&page=4/, shows: "play!" },
  { what: "Helsinki's two searches", hosts: [HELSINKI], ask: (a) => a.find({ from: "2027-01-04", area: "Kallio" }), fill: ({ cities }) => void cities.helsinki.push(...many(350, eventIn("helsinki", { name: "Lasten paja", day: "2027-01-04", from: "10:00", to: "11:00" }))), last: /&page=4/, shows: "Lasten paja" },
  { what: "Helsinki's courses", hosts: [HELSINKI], ask: (a) => a.hobbies({ area: "Kallio" }), fill: ({ cities }) => void cities.helsinki.push(...many(750, eventIn("helsinki", { name: "Sirkuskerho", day: "2027-01-04", from: "10:00", to: "11:00", lastDay: "2027-05-04", more: { type_id: "Course" } }))), last: /&page=8/, shows: "Sirkuskerho" },
  { what: "Sampo's calendar", hosts: ["nukketeatterisampo.fi"], ask: (a) => a.find({ from: "2027-01-04", area: "Helsinki" }), fill: ({ places }) => void places.sampo.push(...many(70, { name: "Kettu ja kuu", day: "2027-01-04", from: "13:00" })), last: /&page=2/, shows: "Kettu ja kuu" },
  { what: "the parishes' list", hosts: ["kirkkovantaalla.fi"], ask: (a) => a.find({ from: "2027-01-04", area: "Vantaa" }), fill: ({ places }) => void places.church.push(...many(35, { name: "Perhekerho", day: "2027-01-04", from: "10:00" })), last: /\/sivu\/4\//, shows: "Perhekerho" },
  { what: "Heureka's part, and its page instead", hosts: ["www.heureka.fi"], ask: (a) => a.find({ from: "2027-01-04", area: "Vantaa" }), last: /tapahtumakalenteri/ },
  { what: "a page that's all there is", hosts: ["cirko.fi"], ask: (a) => a.find({ from: "2027-01-04", area: "Helsinki" }), last: /ohjelmisto/ },
];
const many = <T extends object>(n: number, one: T): T[] => Array.from({ length: n }, (_, i) => ({ ...one, id: "data_source" in one ? `helsinki:n${i}` : 9000 + i, slug: `n${i}` }));

describe.each(PARTS)("while the last request for $what fails", ({ hosts, ask, fill, last, shows }) => {
  test.each<[string, Partial<Parameters<typeof program>[0]>]>([
    ["with an error", { instead: (host, path) => (hosts.includes(host) && last.test(path) ? { status: 500 } : undefined) }],
    ["with nothing", { after: (host, path) => (hosts.includes(host) && last.test(path) ? Infinity : QUICK) }],
  ])("%s: the others are there all the time, the hour's requests last, and the time that's told is right", async (_, how) => {
    const at = program(how);
    fill?.(at.hosts);
    const asked = () => at.heard.filter((h) => hosts.includes(h.host)).length;
    let told: { moment: number; asked: number } | undefined;
    for (let minute = 0; minute < 150; minute++) {
      const before = { at: Date.now(), asked: asked() };
      const { text } = (await at.all(ask))[0]!;
      if (shows) expect(text, `after ${minute} minutes`).toContain(shows);
      expect(text).not.toContain("times in the last hour");
      const [, when] = /[Aa]sk(?:ed)? again after (\d\d:\d\d)/.exec(text)!;
      // Once that minute has begun, it isn't the old answer any more
      if (told && before.at >= told.moment) expect(asked()).toBeGreaterThan(told.asked);
      if (!told || asked() > told.asked) told = { moment: momentAt(dateOf(Date.now()), when!)!, asked: asked() };
      vi.advanceTimersByTime(MINUTE - (Date.now() % MINUTE) + 1);
    }
    Object.assign(at, { instead: () => undefined, after: () => QUICK });
    vi.advanceTimersByTime(11 * MINUTE);
    expect((await at.all(ask))[0]!.text).not.toMatch(/again after|times in the last hour/);
  });
});

test("days that no calendar has aren't asked for", async () => {
  const at = program();
  at.hosts.places.church.push({ name: "Perhekerho", day: "2026-12-30", from: "10:00", slug: "perhekerho/1" } satisfies Show);
  for (const from of ["2029-01-01", "9999-12-31"]) expect((await at.all((a) => a.find({ from })))[0]!.text).toContain("Ask for days within two years. Today is Friday 25 December 2026.");
  for (const day of ["20290101", "99991231", "00010101", "20240101"]) expect((await at.all((a) => a.event({ id: `vantaasrk:0123456789-${day}` })))[0]!.text).toContain("There's no event");
  expect(at.heard).toEqual([]);
  const id = /vantaasrk:\S+/.exec((await at.all((a) => a.find({ from: "2026-12-30", area: "Vantaa" })))[0]!.text)![0];
  expect((await at.all((a) => a.event({ id })))[0]!.text).toContain("Perhekerho");
});
