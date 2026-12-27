/** public.json: how the public server describes itself, to its own pages and to whoever lists it. */
import { readFileSync } from "node:fs";
import { Ajv } from "@modelcontextprotocol/server/validators/ajv";
import { describe, expect, test } from "vitest";
import about from "../public.json" with { type: "json" };
import schema from "../public.schema.json" with { type: "json" };
import { SERVICES } from "../src/data/readers.ts";
import { HELSINKI, type FakeHosts, type Instead } from "./emulator/hosts.ts";
import { eventIn } from "./emulator/samples.ts";
import { program } from "./support/setup.ts";

const valid = new Ajv({ strict: false }).compile(schema);

test("is as its schema says, which misses nothing", () => {
  expect(valid(about), JSON.stringify(valid.errors)).toBe(true);
  for (const field of schema.required) expect(valid({ ...about, [field]: undefined }), field).toBe(false);
  for (const wrong of [
    { description: { ...about.description, fi: "x".repeat(101) } },
    { description: { en: "Only one language" } },
    { subdomain: "events" },
    { examples: { ...about.examples, en: about.examples.en.slice(0, 1) } },
    { sources: [{ ...about.sources[0], licence: undefined }] },
    { check: { ...about.check, expect: [] } },
  ]) expect(valid({ ...about, ...wrong }), JSON.stringify(wrong)).toBe(false);
});

test("knows nothing of where it's listed, and covers the towns that the README names", () => {
  const hosts = new Set((JSON.stringify(about).match(/https?:\/\/[^\s")]+/g) ?? []).map((url) => new URL(url).host));
  expect(hosts).toEqual(new Set([...about.sources.map((source) => new URL(source.url).host), "creativecommons.org"]));
  const readme = readFileSync("README.md", "utf8");
  for (const { fi } of about.places) expect(readme).toContain(fi);
});

describe("its sources", () => {
  test("are all that's ever asked, each with a licence or that none was found", async () => {
    // Heureka is two services on one site, and the cities' own are described where they publish their data
    const PUBLISHED: Record<string, string> = { "api.hel.fi/linkedevents": "https://hri.fi/data/dataset/linked-events-tapahtumarajapinta", "api.espoo.fi": "https://hri.fi/data/dataset/espoon-tapahtumarajapinta", "api.hel.fi/servicemap": "https://hri.fi/data/dataset/helsingin-kaupungin-palvelurekisterin-rest-rajapinta" };
    const at = await program("2026-12-25T10:21:00+02:00");
    await at.answers.find({});
    await at.answers.news({});
    await at.answers.places({ area: "Kallio" });
    const asked = new Set(at.hosts.heard.map((h) => (h.host === HELSINKI ? `${h.host}/${h.path.split("/")[1]}` : h.host)));
    expect(new Set(at.hosts.asked).size).toBe(SERVICES.length);
    expect(new Set(about.sources.map(({ url }) => Object.entries(PUBLISHED).find(([, page]) => page === url)?.[0] ?? new URL(url).host))).toEqual(asked);
    for (const { name, licence } of about.sources) expect([name, licence.en, licence.fi]).toEqual([name, expect.stringMatching(/^(CC BY 4\.0 \(https|No licence was found)/), expect.stringMatching(licence.en.startsWith("CC") ? /^CC BY 4\.0 \(https/ : /^Lisenssiä ei löytynyt/)]);
  });

  test("say it when a site closes itself to programs", () => {
    const closed = about.sources.filter(({ licence }) => licence.en.includes("robots.txt closes it to programs that it doesn't name"));
    expect(closed.map(({ name }) => name)).toEqual(["Ateneum", "Kiasma"]);
    for (const { licence } of closed) expect(licence).toEqual({ en: expect.stringContaining("Only the news feed is read"), fi: expect.stringMatching(/robots\.txt kieltää.*luetaan vain uutissyöte/) });
  });
});

describe("the question that shows whether it works", () => {
  const { check } = about;
  /** In a program that has asked nothing yet */
  async function answered(now: string, change: (hosts: FakeHosts) => void = () => undefined): Promise<boolean> {
    const { hosts, answers } = await program(now);
    change(hosts);
    const text = await answers.find(check.arguments as Parameters<typeof answers.find>[0]).catch((err: Error) => `Error: ${err.message}`);
    // It looks for the texts only in an answer that isn't an error
    return !text.startsWith("Error: ") && check.expect.every((said) => text.includes(said));
  }
  /** In a holiday the calendar has only something for adults, elsewhere */
  const nothing = (hosts: FakeHosts) => (hosts.cities.helsinki = [eventIn("helsinki", { name: "Luento", keywords: [], day: "2020-01-01", lastDay: "2030-01-01", from: "10:00", to: "11:00" })]);

  test("is a tool's, and asks only one service", async () => {
    expect(check).toMatchObject({ tool: "kids_find", arguments: { area: "Kallio", when: "weekend" } });
    const { hosts, answers } = await program("2027-01-16T12:00:00+02:00");
    await answers.find({ area: "Kallio", when: "weekend" });
    expect(new Set(hosts.asked)).toEqual(new Set(["helsinki"]));
  });

  test.each(["2026-12-24T18:00:00+02:00", "2026-12-26T12:00:00+02:00", "2027-01-01T00:30:00+02:00", "2027-03-28T23:59:00+03:00", "2027-07-07T08:00:00+03:00", "2027-07-18T23:30:00+03:00"])("is answered at %s, also when nothing is on", async (now) => {
    expect(await answered(now)).toBe(true);
    expect(await answered(now, nothing)).toBe(true);
  });

  test.each<[string, Instead | "hang up"]>([
    ["nothing", "hang up"],
    ["a refusal", { status: 403 }],
    ["too many questions", { status: 429 }],
    ["an error", { status: 500 }],
    ["no such page", { status: 404 }],
    ["a web page", { body: "<html>Huoltokatko</html>" }],
    ["another form", { body: '{"meta":{"count":3,"next":null},"data":[]}' }],
  ])("isn't, when the service answers with %s", async (_, instead) => {
    expect(await answered("2027-01-16T12:00:00+02:00", (hosts) => (hosts.instead = () => instead))).toBe(false);
  });
});
