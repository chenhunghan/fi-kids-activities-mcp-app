/**
 * The way to every service: how often it's asked, how long it's left alone after
 * a failure, and what's kept of its answers. Everything it knows is in the
 * storage, so another process, or the server after a restart, knows it too.
 */
import type { Kept } from "../kept.ts";
import { Tell } from "../tell.ts";
import { clock } from "../when.ts";
import { type Answer, NoAnswer, pauseOf, type Send } from "./send.ts";

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** So long a failure is remembered. Waiting for a service that's down takes long each time */
export const AWAY = 2 * MINUTE;

export interface Service {
  /** For the storage, and in SERVICE_IDS */
  id: string;
  name: string;
  /** Requests an hour at most */
  most: number;
}

/** Every service's id. On a computer, a reset waits for all of them */
export const SERVICE_IDS = ["helsinki", "espoo", "ham", "amosrex", "heureka", "korkeasaari", "ateneum", "kiasma", "museot", "heurekaday", "sampo", "raatikko", "kapsakki", "cirko", "merkki", "ilmailumuseo", "teatterimuseo", "vantaasrk", "hurjaruuth", "svenskateatern", "netticket", "servicemap", "hauki"];

/** So many answers are waited for at once. Cloudflare lets six connections of a request wait, and a seventh would use up its time in the queue */
const AT_ONCE = 6;

/** Runs one at a time for each service: on a computer over all of its processes */
export type Alone = <T>(name: string, run: () => Promise<T>) => Promise<T>;

export class Gate {
  private kept: Kept;
  private send: Send;
  private alone: Alone;
  private busy = 0;
  private queue: (() => void)[] = [];

  constructor(kept: Kept, send: Send, alone: Alone) {
    this.kept = kept;
    this.send = send;
    this.alone = alone;
  }

  now = (): number => this.kept.now();

  /** What's kept under a name, or what `load` brings, kept for as long as `ms` says. Whoever asks for the same meanwhile waits for it. */
  async keep<T>(service: Service, name: string, load: () => Promise<T>, ms: (value: T) => number): Promise<T> {
    const had = this.kept.get<T>(name);
    if (had !== undefined) return had;
    return this.alone(service.id, async () => {
      const meanwhile = this.kept.get<T>(name);
      if (meanwhile !== undefined) return meanwhile;
      const value = await load();
      try {
        this.kept.put(name, value, ms(value));
      } catch {
        // Too big for the storage, or no room there. The answer is here all the same, and is only asked for again next time
      }
      return value;
    });
  }

  /** One answer of 200, or of 404 with `orNone`, also for a 410. A Tell with the reason for anything else. */
  async ask(service: Service, url: string, limits: { ms: number; bytes: number }, orNone = false): Promise<Answer> {
    const away = this.kept.get<{ why: string }>(`away ${service.id}`);
    if (away) throw new Tell(away.why);
    const count = () => this.kept.allow({ what: `asked ${service.id}`, most: service.most, ms: HOUR });
    const allowed = count();
    if (!allowed.ok) throw new Tell(`${service.name} has been asked ${service.most} times in the last hour, the most this server does. It can go on after ${this.after(allowed.waitMs)}.`);
    let answer: Answer;
    try {
      answer = await this.inTurn(() => this.send(url, { ...limits, again: () => count().ok }));
    } catch (err) {
      if (err instanceof NoAnswer) throw this.failed(service, "didn't answer");
      throw err;
    }
    const pause = pauseOf(answer, this.now());
    if (pause !== undefined) throw this.failed(service, "turned this server's request away", pause);
    // Gone for good is how some say that an entry was deleted
    if (orNone && answer.status === 410) return { ...answer, status: 404 };
    if (answer.status !== 200 && !(orNone && answer.status === 404)) throw this.failed(service, `answered with an error (${answer.status})`);
    return answer;
  }

  private async inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (this.busy < AT_ONCE) this.busy++;
    // Whoever is done gives its place on
    else await new Promise<void>((go) => this.queue.push(go));
    try {
      return await run();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.busy--;
    }
  }

  /** Remembers that it's in trouble, and says so. */
  failed(service: Service, what: string, ms = AWAY): Tell {
    const why = `${service.name} ${what}. It's asked again after ${this.after(ms)}.`;
    this.kept.put(`away ${service.id}`, { why }, ms);
    return new Tell(why);
  }
  /** Up to a day: then a clock is enough. The minute after, so that it's true from its start on */
  private after = (ms: number): string => clock(this.now() + ms + MINUTE - 1);
}
