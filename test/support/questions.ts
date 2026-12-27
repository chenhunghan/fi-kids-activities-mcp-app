/** What both of the servers in this repository are asked, to compare their answers with those of a person's own computer. */
import type { Client } from "@modelcontextprotocol/client";
import { addDays, dateOf, weekday } from "../../src/when.ts";

/** The whole weekend that the samples are around, whatever day it is */
const TODAY = dateOf(Date.now());
export const SATURDAY = addDays(TODAY, 5 - weekday(TODAY) + (weekday(TODAY) > 4 ? 7 : 0));
export const SUNDAY = addDays(SATURDAY, 1);

export const WEEKEND = { from: SATURDAY, to: SUNDAY };
/** Every tool with what matters about its arguments. Some find nothing, and some aren't right. */
export const QUESTIONS: [name: string, args: Record<string, unknown>][] = [
  ["find", {}],
  ["find", WEEKEND],
  ["find", { ...WEEKEND, area: "Kallio", age: 4 }],
  ["find", { ...WEEKEND, free_only: true, words: "kirjasto", page: 1 }],
  ["find", { when: "", from: SATURDAY, to: null, area: "", age: "", free_only: null, words: "", page: null }],
  ["find", { ...WEEKEND, area: "Tampere" }],
  ["find", { ...WEEKEND, words: "lohikäärme" }],
  ["find", { when: "someday" }],
  ["find", { age: 18 }],
  ["event", { id: "espooevents:workshop" }],
  ["event", { id: "ham:501" }],
  ["event", { id: "museot:701" }],
  ["event", { id: "helsinki:gone" }],
  ["event", { id: "../user" }],
  ["venue_news", {}],
  ["venue_news", { venue: "Kiasma", days: 1 }],
  ["venue_news", { venue: "Louvre" }],
  ["hobbies", {}],
  ["hobbies", { area: "Kallio", age: 8, words: "sirkus", free_only: false, starts_from: SATURDAY }],
  ["hobbies", { area: "", age: "", words: "", free_only: null, starts_from: "", page: null }],
  ["hobbies", { area: "Vantaa" }],
  ["places", { area: "Kallio" }],
  ["places", { area: "Tapiola, Espoo", kind: "library", day: SATURDAY }],
  ["places", { area: "Kallio", kind: "", day: "" }],
  ["places", { area: "Keksitynkatu 1" }],
  ["places", {}],
];
export const answerOf = async (client: Client, name: string, args: Record<string, unknown>) => {
  const { content, isError } = (await client.callTool({ name: `kids_${name}`, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  // This moment isn't the same for both on a slow computer
  return { name, args, isError: isError === true, text: content.map((c) => c.text.replace(/\b([Rr]ead|after) \d\d:\d\d/g, "$1")) };
};
