/** What all tools say in the same way. */
import type { Area } from "./areas.ts";
import type { Ages, Event } from "./data/events.ts";
import { Tell } from "./tell.ts";
import { quote } from "./text.ts";
import { clock } from "./when.ts";

/** An empty text or null is what assistants send for what they don't use */
export type Maybe<T> = T | "" | null | undefined;

export const LINES = 20;
/** A page of long lines has fewer of them */
export const CHARACTERS = 4_000;
export const NAME = 90;
/** Why something is missing. Its end says when to ask again */
export const REASON = 500;
const PRICE = 60;

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const isIn = (e: Pick<Event, "city" | "areas">, area: Area | undefined): boolean => !area || (e.city === area.city && (!area.district || e.areas.includes(area.district.toLowerCase())));
/** Those that an area leaves out because they don't say where they are */
export function unplaced(all: Pick<Event, "city" | "areas">[], area: Area | undefined): string[] {
  if (!area) return [];
  const [place, district] = [all.filter((e) => !e.city).length, area.district ? all.filter((e) => e.city === area.city && e.areas.length < 2).length : 0];
  return [...(place ? [`${place} whose place isn't given`] : []), ...(district ? [`${district} whose district isn't given`] : [])];
}

/** How old something is. It was read at a moment, and is never older than so many hours */
export type SayRead = (at: number, hours: number) => string;
export const readAt: SayRead = (at) => `read ${clock(at)}`;

/** Any other error isn't told: its text could hold what was asked */
export function whyOf(reason: unknown): string {
  if (reason instanceof Tell) return reason.message;
  throw reason;
}

export const sayAges = ({ least, most }: Ages): string => (least === undefined ? `up to ${most}` : most === undefined ? `${least}+` : least === most ? `${least}` : `${least}–${most}`);
/** "15 €" as it is, and anything longer in quotes: it's somebody's sentence */
const isPlainPrice = (text: string): boolean => /^(?:alk\. ?)?\d[\d\s.,–-]*(?:€|e|eur|euroa)(?:\s*[/–-]\s*\d[\d\s.,]*(?:€|e|eur|euroa))*$/i.test(text) && text.length <= 30;
export function sayPrice(e: Pick<Event, "free" | "named" | "prices" | "paid">): string {
  if (e.free) return e.named ? "free, but its text names a price" : "free";
  if (!e.prices.length) return e.paid ? "paid, price not given" : "price not given";
  const together = e.prices.join(" / ");
  return e.prices.every(isPlainPrice) && together.length <= PRICE ? together : quote(together, PRICE);
}
