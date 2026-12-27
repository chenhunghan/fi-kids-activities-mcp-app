/**
 * The way to every service: how often it's asked, how long it's left alone after
 * a failure, and what's kept of its answers. Everything it knows is in the
 * storage, so another process, or the server after a restart, knows it too.
 */
import { AsyncLocalStorage } from "node:async_hooks";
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

/** One question waits for so many answers at once. Cloudflare lets six connections of a request wait, and a seventh would use up its time in the queue */
const AT_ONCE = 6;
/**
 * A question that has taken so long, also waiting for its turn, asks for nothing
 * more: assistants give up after about a minute. An answer that's on its way then
 * has until its end, which is as long as most of them get at all.
 */
export const PATIENCE = 35_000;
export const END = 45_000;

/** What an assistant asks for at once: since when, and what it waits for */
class Question {
  private since = Date.now();
  private busy = 0;
  private queue: (() => void)[] = [];

  taken = (): number => Date.now() - this.since;

  async inTurn<T>(run: () => Promise<T>): Promise<T> {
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
}
const asking = new AsyncLocalStorage<Question>();
/** All that `run` asks for is one question. It begins now */
export const oneQuestion = <T>(run: () => T): T => asking.run(new Question(), run);

/** Nothing about the service, so nobody else should hear it */
const loading = new AsyncLocalStorage<{ own: boolean }>();
/** The service failed in what was asked, and that isn't asked again for a while */
class Failure extends Tell {}

/** Runs one at a time for each service: on a computer over all of its processes */
export type Alone = <T>(name: string, run: () => Promise<T>) => Promise<T>;

export class Gate {
  private kept: Kept;
  private send: Send;
  private alone: Alone;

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
    const away = this.resting(service.id, name);
    if (away) throw away;
    return this.inQueue(service, async () => {
      const meanwhile = this.kept.get<T>(name);
      if (meanwhile !== undefined) return meanwhile;
      const now = this.resting(name);
      if (now) throw now;
      const mine = { own: false };
      let value: T;
      try {
        value = await loading.run(mine, load);
      } catch (err) {
        if (err instanceof Failure) this.kept.put(`away ${name}`, { why: err.message }, AWAY);
        throw err;
      }
      try {
        if (!mine.own) this.kept.put(name, value, ms(value));
      } catch {
        // Too big for the storage, or no room there. The answer is here all the same, and is only asked for again next time
      }
      return value;
    });
  }

  /**
   * One at a time for each service. After PATIENCE a question asks for nothing when
   * its turn comes, but another one may have brought the same by then, so it waits
   * until its end. With a slow service the queue can be minutes long.
   */
  private async inQueue<T>(service: Service, run: () => Promise<T>): Promise<T> {
    const taken = asking.getStore()?.taken() ?? 0;
    if (taken >= PATIENCE) throw this.late(service);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(this.late(service)), END - taken);
    });
    try {
      return await Promise.race([this.alone(service.id, run), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  private late = ({ id, name }: Service): Tell => this.resting(id) ?? new Tell(`${name} couldn't be asked in time: it's slow now, or others are waiting for it too. Ask again in a minute.`);

  /** One answer of 200, or of 404 with `orNone`, also for a 410. A Tell with the reason for anything else. `one`: only about one event, whose id anybody can make up */
  async ask(service: Service, url: string, limits: { ms: number; bytes: number }, { orNone = false, one = false } = {}): Promise<Answer> {
    const question = asking.getStore() ?? new Question();
    return question.inTurn(async () => {
      const away = this.resting(service.id);
      if (away) throw away;
      const taken = question.taken();
      if (taken >= PATIENCE) throw this.late(service);
      const count = () => {
        try {
          return this.kept.allow({ what: `asked ${service.id}`, most: service.most, ms: HOUR });
        } catch (err) {
          // Only whoever asks has no more requests left
          const load = loading.getStore();
          if (load) load.own = true;
          throw err;
        }
      };
      const allowed = count();
      if (!allowed.ok) throw new Tell(`${service.name} has been asked ${service.most} times in the last hour, the most this server does. It can go on after ${this.after(allowed.waitMs)}.`);
      let answer: Answer;
      try {
        answer = await this.send(url, { bytes: limits.bytes, ms: Math.min(limits.ms, END - taken), again: () => count().ok });
      } catch (err) {
        // Everybody in the queue has waited for it, and the next ones would wait as long
        if (err instanceof NoAnswer) throw this.rest(service, "didn't answer");
        throw err;
      }
      const pause = pauseOf(answer, this.now());
      if (pause !== undefined) throw this.rest(service, "turned this server's request away", pause);
      // Gone for good is how some say that an entry was deleted
      if (orNone && answer.status === 410) return { ...answer, status: 404 };
      if (answer.status !== 200 && !(orNone && answer.status === 404)) throw this.failed(service, `answered with an error (${answer.status})`, { one });
      return answer;
    });
  }

  /** Why one of these is left alone */
  private resting(...names: string[]): Tell | undefined {
    const [first] = names.flatMap((name) => this.kept.get<{ why: string }>(`away ${name}`) ?? []);
    return first && new Tell(first.why);
  }

  /**
   * It failed in what was asked: `keep` lets that rest, because everything else may
   * be fine. A second failure is the whole service's trouble, unless it's only
   * about `one` event. It's never the same one again, since that rests for as long.
   */
  failed(service: Service, what: string, { one = false } = {}): Tell {
    const trouble = `trouble ${service.id}`;
    if (!one && this.kept.get(trouble) !== undefined) return this.rest(service, what);
    if (!one) this.kept.put(trouble, 1, AWAY);
    return new Failure(this.sayAway(service, what, AWAY));
  }
  /** Leaves it alone, and says why. */
  private rest(service: Service, what: string, ms = AWAY): Tell {
    const why = this.sayAway(service, what, ms);
    this.kept.put(`away ${service.id}`, { why }, ms);
    return new Tell(why);
  }
  private sayAway = ({ name }: Service, what: string, ms: number): string => `${name} ${what}. It's asked again after ${this.after(ms)}.`;
  /** Up to a day: then a clock is enough. The minute after, so that it's true from its start on */
  private after = (ms: number): string => clock(this.now() + ms + MINUTE - 1);
}
