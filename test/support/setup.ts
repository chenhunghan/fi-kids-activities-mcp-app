import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { Answers } from "../../src/answers.ts";
import { type Alone, Gate } from "../../src/data/gate.ts";
import { sourcesOver } from "../../src/data/readers.ts";
import { send } from "../../src/data/send.ts";
import { openKept } from "../../src/local/files.ts";
import { FakeHosts } from "../emulator/hosts.ts";

const undo: (() => unknown)[] = [];
/** Runs after the test, the latest first. */
export const later = (fn: () => unknown): void => void undo.push(fn);
afterEach(async () => {
  for (const fn of undo.splice(0).reverse()) await fn();
});

export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "fi-kids-activities-test-"));
  later(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return folder;
}

/** What's remembered, in memory only, with a clock that the test moves */
export function memory(now?: () => number) {
  const { kept, database, close } = openKept(undefined, now);
  later(close);
  return { kept, database };
}

/** The program's parts over imitated hosts, in memory only, with a clock that the test moves */
export async function program(now: string) {
  const clock = { at: Date.parse(now) };
  const hosts = await new FakeHosts(clock.at).start();
  process.env["FAKE_HOSTS"] = hosts.url;
  const { kept, database, close } = openKept(undefined, () => clock.at);
  later(() => {
    delete process.env["FAKE_HOSTS"];
    hosts.stop();
    close();
  });
  const queues = new Map<string, Promise<unknown>>();
  const alone: Alone = (name, run) => {
    const next = (queues.get(name) ?? Promise.resolve()).then(run);
    queues.set(name, next.catch(() => undefined));
    return next;
  };
  const sources = sourcesOver(new Gate(kept, send, alone));
  return { clock, hosts, kept, database, ...sources, answers: new Answers(sources, () => clock.at) };
}

/** Everything on the disk, as text */
export const onDisk = (folder: string): string =>
  readdirSync(folder, { recursive: true, encoding: "utf8", withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => readFileSync(join(f.parentPath, f.name), "latin1"))
    .join("\n");

/** Waits until something is true, however long this computer needs. */
export async function until<T>(what: string, look: () => T | Promise<T>, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`Waited in vain: ${what}`);
}
