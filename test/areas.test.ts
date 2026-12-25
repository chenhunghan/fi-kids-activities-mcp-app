import { expect, test } from "vitest";
import { areaAsked } from "../src/areas.ts";

const refusal = (text: string): string => {
  try {
    return expect.unreachable(JSON.stringify(areaAsked(text)));
  } catch (err) {
    return (err as Error).message;
  }
};

test("the three cities and Helsinki's districts, however they're written", () => {
  for (const none of [undefined, null, "", " ", "Helsinki region", "Pääkaupunkiseutu", "capital region", "Helsinki, Espoo, Vantaa", "Vantaa, Helsinki and Espoo", "Helsinki, Espoo ja Vantaa, Suomi"]) expect(areaAsked(none)).toBeUndefined();
  expect([areaAsked("espoo"), areaAsked("Vanda"), areaAsked("Helsingfors")]).toEqual([{ city: "Espoo" }, { city: "Vantaa" }, { city: "Helsinki" }]);
  expect([areaAsked("Helsinki, Finland"), areaAsked("Espoo, Suomi")]).toEqual([{ city: "Helsinki" }, { city: "Espoo" }]);
  for (const kallio of ["Kallio", "kallio, Helsinki", "Kallio,helsingfors", "Kallio, Helsinki, Finland"]) expect(areaAsked(kallio)).toEqual({ city: "Helsinki", district: "Kallio" });
});

test("another town, or a part of Espoo, is refused and not empty", () => {
  for (const other of ["Tampere", "Kauniainen", "Tapiola", "Tapiola, Espoo", "Kallio, Espoo", "Turku, Finland", "Finland", "Helsinki, Espoo, Turku"]) expect(refusal(other)).toMatch(/isn't covered, so this says nothing about what's on there/);
});

test("a name of several districts asks for one, and takes the answer", () => {
  const said = refusal("Töölö");
  expect(said).toContain("Etu-Töölö, Taka-Töölö");
  expect(areaAsked("Etu-Töölö")).toEqual({ city: "Helsinki", district: "Etu-Töölö" });
  // Part of a word is no match: Malmi isn't in Kampinmalmi
  expect(areaAsked("Malmi")).toEqual({ city: "Helsinki", district: "Malmi" });
});
