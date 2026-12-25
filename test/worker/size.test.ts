/** The largest answer of a city on Cloudflare, whose storage has a limit for one value. */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { addDays, dateOf } from "../../src/when.ts";
import { eventIn } from "../emulator/samples.ts";
import { call } from "../support/computer.ts";
import { server } from "../support/server.ts";

/** Characters of the largest value in the object's storage */
const largest = (folder: string): number =>
  Math.max(
    ...readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".sqlite"))
      .flatMap((f) => {
        const db = new DatabaseSync(join(folder, f));
        const has = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'kept'").get();
        const n = has ? Number(db.prepare("SELECT max(length(value)) AS n FROM kept").get()!["n"]) : 0;
        db.close();
        return n;
      }),
  );

test("800 events with the longest texts are answered, and kept for the next question", async () => {
  const at = await server();
  const from = addDays(dateOf(Date.now()), 10);
  // The interface allows a name of 255 characters
  const long = (start: string, n: number) => Object.fromEntries(["fi", "sv", "en"].map((l) => [l, `${start} ${l} ${"ä".repeat(n)}`]));
  const made = (i: number, word: string, more: object) => eventIn("helsinki", { id: `helsinki:n${i}`, name: long(`${word} ${i}`, 240), day: addDays(from, Math.floor((i % 400) / 14)), from: "10:00", to: "11:00", prices: ["1", "2", "3", "4", "5"].map((p) => `${p} € ${"ö".repeat(300)}`), more: { short_description: long(word, 300) }, ...more });
  at.hosts.cities.helsinki = [...Array.from({ length: 400 }, (_, i) => made(i, "paja", {})), ...Array.from({ length: 400 }, (_, i) => made(400 + i, "lapset", { keywords: [] }))];
  const app = await at.assistant();
  const ask = () => call(app, "find", { from, to: addDays(from, 30), area: "Kallio" });
  expect((await ask()).split("\n", 2)).toEqual([expect.stringContaining("Found 800 on these days"), expect.stringMatching(/^No ages/)]);
  const asked = at.hosts.heard.length;
  expect(asked).toBeGreaterThanOrEqual(8);
  expect(await ask()).toMatch(/Found 800 on these days/);
  expect(at.hosts.heard).toHaveLength(asked);
  await at.mf.dispose();
  // Half of what Cloudflare allows for one value
  expect(largest(at.folder)).toBeLessThan(4_000_000);
}, 120_000);
