import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SERVICES } from "../src/data/readers.ts";
import { clear, FILE, locked, lockOf, openKept } from "../src/local/files.ts";
import { call, computer } from "./support/computer.ts";
import { later, onDisk, program, temporaryFolder, until } from "./support/setup.ts";

const ended = (child: { once(event: "exit", fn: (code: number | null) => void): unknown }) => new Promise<number | null>((done) => child.once("exit", done));
const ESPOO = { when: "next_week", area: "Espoo" };

const IDS = SERVICES.map(({ id }) => id);

describe("the command", () => {
  test("answers an assistant, and what it read is there the next time, in a folder that only this person can read", async () => {
    const pc = await computer();
    const first = await pc.assistant();
    expect(await call(first, "find", { ...ESPOO, when: "today" })).toContain("Read ");
    await first.close();
    await call(await pc.assistant(), "find", { ...ESPOO, when: "today" });
    expect(pc.hosts.asked.sort()).toEqual(["espoo", "museot"]);
    if (process.platform !== "win32") {
      expect(statSync(pc.folder).mode & 0o777).toBe(0o700);
      for (const file of readdirSync(pc.folder)) expect(statSync(join(pc.folder, file)).mode & 0o077, file).toBe(0);
    }
  });

  test("two assistants at once: each service is asked once", async () => {
    const pc = await computer();
    const [one, two] = await Promise.all([pc.assistant(), pc.assistant()]);
    const all = await Promise.all([call(one, "find", ESPOO), call(two, "find", ESPOO), call(one, "venue_news", { venue: "Kiasma" }), call(two, "venue_news", { venue: "Kiasma" })]);
    for (const text of all) expect(text).toMatch(/[Rr]ead \d\d:\d\d/);
    expect(pc.hosts.asked.sort()).toEqual(["espoo", "kiasma", "museot"]);
  });

  test("ends with its assistant, also while a service hasn't answered", async () => {
    const pc = await computer();
    let answer = (): void => undefined;
    pc.hosts.instead = () => new Promise((done) => (answer = () => done(undefined)));
    const child = pc.start();
    const end = ended(child);
    const say = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "kids_venue_news", arguments: { venue: "Kiasma" } } });
    await until("the service to be asked", () => pc.hosts.heard.length === 1);
    child.stdin.end();
    expect(await end).toBe(0);
    answer();
  });

  test("what was asked leaves nothing on the disk, except the days", async () => {
    const pc = await computer();
    const client = await pc.assistant();
    await call(client, "find", { words: "lohikäärmesaari", area: "Lauttasaari", age: 7 });
    const saved = onDisk(pc.folder);
    expect(saved).toContain("events helsinki 20");
    for (const asked of ["lohik", "Lauttasaari", "lauttasaari"]) expect(saved).not.toContain(asked);
  });

  test("reset deletes everything, also a damaged file", async () => {
    const pc = await computer();
    await call(await pc.assistant(), "find", ESPOO);
    expect(onDisk(pc.folder)).toContain("events espoo");
    expect(await pc.run(["reset"])).toMatchObject({ code: 0, stdout: expect.stringContaining("Everything it kept is deleted") });
    expect(onDisk(pc.folder)).not.toContain("events espoo");
    const { database, close } = openKept(join(pc.folder, FILE));
    expect(database.all("SELECT * FROM kept")).toEqual([]);
    close();
    writeFileSync(join(pc.folder, FILE), "x".repeat(8192));
    expect(await pc.run([])).toMatchObject({ code: 1, stderr: expect.stringContaining("is damaged. Delete it with the command reset") });
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(existsSync(join(pc.folder, FILE))).toBe(false);
  });

  test("after a reset, an assistant that's open goes on: it asks again", async () => {
    const pc = await computer();
    const open = await pc.assistant();
    await call(open, "venue_news", { venue: "Kiasma" });
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(await call(open, "venue_news", { venue: "Kiasma" })).toContain("Tulevat näyttelyt");
    // And it shares what it has with the next one
    await call(await pc.assistant(), "venue_news", { venue: "Kiasma" });
    expect(pc.hosts.asked).toEqual(["kiasma", "kiasma"]);
  });

  test("reset waits for whichever service is being asked, so nothing is written down after it", async () => {
    // One that's missing in the list wouldn't be waited for
    const at = await program("2026-12-25T10:21:00+02:00");
    await Promise.all([at.answers.find({}), at.answers.news({}), at.answers.places({ area: "Kallio" })]);
    expect(new Set(IDS)).toEqual(new Set(at.database.all("SELECT name FROM kept WHERE name LIKE 'times asked %'").map((r) => String(r["name"]).slice(12))));
    for (const service of [IDS[0]!, IDS.at(-1)!]) {
      const folder = temporaryFolder();
      const { kept, close } = openKept(join(folder, FILE));
      later(close);
      let answer = (): void => undefined;
      const asking = locked(join(folder, lockOf(service)), () => new Promise<void>((done) => (answer = () => done(kept.put("events", 1)))));
      const reset = clear(folder, IDS);
      answer();
      expect(kept.get("events")).toBe(1);
      await Promise.all([asking, reset]);
      expect(kept.get("events")).toBeUndefined();
    }
  });

  test("an unknown word explains what there is, and touches nothing", async () => {
    const pc = await computer();
    expect(await pc.run(["setup"])).toMatchObject({ code: 1, stdout: expect.stringContaining("reset     delete the events that were kept") });
    expect(await pc.run(["--help"])).toMatchObject({ code: 0 });
    expect(existsSync(pc.folder)).toBe(false);
  });
});
