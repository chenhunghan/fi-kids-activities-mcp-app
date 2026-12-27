/**
 * The way to every service: how often it's asked, how long it's left alone after
 * a failure, and what's kept of its answers. Everything it knows is in the
 * storage, so another process, or the server after a restart, knows it too.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { Kept } from "../kept.ts";
import { Tell } from "../tell.ts";
import { clock } from "../when.ts";
import { type Answer, NoAnswer, pauseOf, type Send } from "./send.ts";

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/**
 * So long a failure is remembered, and an answer kept that lacks something because of
 * one. All of it is asked for again then: six times an hour has to fit into `most`
 * with every page, or the pages that work would be lost too.
 */
export const AWAY = 10 * MINUTE;

export interface Service {
  /** For the storage */
  id: string;
  name: string;
  /** Requests an hour at most */
  most: number;
  /** It's asked for the same whatever the question is, so one reading serves them all */
  alike?: true;
}

/**
 * So long a whole service is left alone when it's silent, or fails in a second thing
 * within that time. Everybody loses it then, so it's as short as its limit allows:
 * asking once after each rest takes half of an hour's requests at most.
 */
const pauseFor = ({ most }: Service): number => (2 * HOUR) / most;

/** One question waits for so many answers at once. Cloudflare lets six connections of a request wait, and a seventh would use up its time in the queue */
const AT_ONCE = 6;
/**
 * A question that has taken so long, also waiting for its turn, asks for nothing
 * more, and at its end it waits for nothing either: assistants give up after about
 * a minute. What's on its way then is kept for whoever asks next.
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

interface Load {
  /** What failed says nothing about the service, so nobody else should hear it */
  own: boolean;
  /** Something of it is there already, and is kept without the rest when that fails */
  begun: boolean;
}
const loading = new AsyncLocalStorage<Load>();
/** The service failed in what was asked, and that isn't asked again for a while */
class Failure extends Tell {}

/** The storage's names can be read there. This one doesn't tell which district it was, or what somebody typed as an event's id */
export const named = (what: string, asked: string): string => `${what} ${createHash("sha256").update(asked).digest("hex").slice(0, 20)}`;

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
      const mine: Load = { own: false, begun: false };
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(this.late(service, "in a minute")), END - taken);
    });
    try {
      return await Promise.race([this.alone(service.id, run), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  private late = ({ id, name }: Service, when: string): Tell => this.resting(id) ?? new Tell(`${name} couldn't be asked in time: it's slow now, or others are waiting for it too. Ask again ${when}.`);

  /** One answer of 200, or of 404 with `orNone`, also for a 410. A Tell with the reason for anything else. `one`: only about one event, whose id anybody can make up */
  async ask(service: Service, url: string, limits: { ms: number; bytes: number }, { orNone = false, one = false } = {}): Promise<Answer> {
    const question = asking.getStore() ?? new Question();
    const load = loading.getStore();
    return question.inTurn(async () => {
      const away = this.resting(service.id);
      if (away) throw away;
      if (question.taken() >= PATIENCE) throw this.late(service, load?.begun ? `after ${this.after(AWAY)}` : "in a minute");
      const count = () => {
        try {
          return this.kept.allow({ what: `asked ${service.id}`, most: service.most, ms: HOUR });
        } catch (err) {
          // Only whoever asks has no more requests left
          if (load) load.own = true;
          throw err;
        }
      };
      const allowed = count();
      if (!allowed.ok) throw new Tell(`${service.name} has been asked ${service.most} times in the last hour, the most this server does. It can go on after ${this.after(allowed.waitMs)}.`);
      let answer: Answer;
      try {
        answer = await this.send(url, { ...limits, again: () => count().ok });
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
      if (load) load.begun = true;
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
   * be fine. A second failure soon after it is the whole service's trouble, unless it's only
   * about `one` event. It's never the same one again, since that rests for as long.
   */
  failed(service: Service, what: string, { one = false } = {}): Tell {
    const trouble = `trouble ${service.id}`;
    if (!one && this.kept.get(trouble) !== undefined) return this.rest(service, what);
    if (!one) this.kept.put(trouble, 1, pauseFor(service));
    return new Failure(this.sayAway(service, what, AWAY));
  }
  /** Leaves it alone, and says why. */
  private rest(service: Service, what: string, ms = pauseFor(service)): Tell {
    const why = this.sayAway(service, what, ms);
    this.kept.put(`away ${service.id}`, { why }, ms);
    return new Tell(why);
  }
  private sayAway = ({ name }: Service, what: string, ms: number): string => `${name} ${what}. It's asked again after ${this.after(ms)}.`;
  /**
   * Up to a day: then a clock is enough. The minute after, so that it's true from its
   * start on. What was read beside a failure is kept for AWAY, and its reading can go on
   * for up to a minute after it.
   */
  private after = (ms: number): string => clock(this.now() + (loading.getStore()?.begun ? Math.max(ms, AWAY + MINUTE) : ms) + MINUTE - 1);
}
