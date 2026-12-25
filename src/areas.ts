/** Where: the three cities, and Helsinki's districts. */
import { Tell } from "./tell.ts";

export const CITIES = ["Helsinki", "Espoo", "Vantaa"] as const;
export type CityName = (typeof CITIES)[number];

const ALSO: Record<string, CityName> = { helsingfors: "Helsinki", esbo: "Espoo", vanda: "Vantaa" };
const ALL = /^(the )?(helsinki |capital |helsinki capital |greater helsinki )(region|area|metropolitan area)$|^pääkaupunkiseutu$|^greater helsinki$|^huvudstadsregionen$/;

/** The names of the city's own division. An event names up to three of them: Kallio is in Kallio, and Linjat too */
const DISTRICTS =
  "Ala-Malmi,Alppiharju,Alppila,Arabianranta,Aurinkolahti,Eira,Etelä-Haaga,Etelä-Hermanni,Etelä-Vuosaari,Etu-Töölö,Haaga,Hakuninmaa,Harju,Heikinlaakso,Hermanni,Hermanninmäki,Hernesaari,Herttoniemen yritysalue,Herttoniemenranta,Herttoniemi,Itä-Pakila,Itä-Pasila,Itäkeskus,Jakomäki,Jollas,Jätkäsaari,Kaarela,Kaartinkaupunki,Kaivopuisto,Kalasatama,Kallahti,Kallio,Kampinmalmi,Kamppi,Kannelmäki,Karhusaari,Katajanokka,Keski-Pasila,Keski-Vuosaari,Kivihaka,Kivikko,Kluuvi,Konala,Kontula,Koskela,Kotkavuori,Kruununhaka,Kulosaari,Kumpula,Kurkimäki,Kuusisaari,Käpylä,Laajasalo,Laakso,Lassila,Latokartano,Lauttasaari,Lehtisaari,Linjat,Länsi-Herttoniemi,Länsi-Pakila,Länsi-Pasila,Länsisatama,Malmi,Malminkartano,Marjaniemi,Maunula,Maununneva,Meilahti,Mellunkylä,Mellunmäki,Meri-Rastila,Merihaka,Metsälä,Munkkiniemi,Munkkivuori,Mustikkamaa-Korkeasaari,Myllykallio,Myllypuro,Niemenmäki,Niinisaari,Oulunkylä,Pakila,Paloheinä,Pasila,Patola,Pihlajamäki,Pihlajisto,Pitäjänmäen yritysalue,Pitäjänmäki,Pohjois-Haaga,Pohjois-Pasila,Puistola,Pukinmäki,Punavuori,Puotila,Puotinharju,Rastila,Reijola,Reimarla,Roihupellon teollisuusalue,Roihuvuori,Ruoholahti,Ruskeasuo,Santahamina,Siltamäki,Suomenlinna,Suurmetsä,Suutarila,Sörnäinen,Taka-Töölö,Talosaari,Tali,Tammisalo,Tapanila,Tapaninkylä,Tapaninvainio,Tapulikaupunki,Toukola,Torkkelinmäki,Torpparinmäki,Tuomarinkylä,Töyrynummi,Ullanlinna,Ultuna,Vallila,Vanha Munkkiniemi,Vanhakaupunki,Vartioharju,Vartiokylä,Vattuniemi,Veräjämäki,Vesala,Viikin tiedepuisto,Viikki,Vilhonvuori,Vironniemi,Vuosaari,Yliskylä,Östersundom".split(",");

export interface Area {
  city: CityName;
  /** One of Helsinki's */
  district?: string;
}

/** Also by its Swedish name */
export const cityOf = (name: string): CityName | undefined => CITIES.find((c) => c.toLowerCase() === name.toLowerCase()) ?? ALSO[name.toLowerCase()];

/** What's between commas, without the country at the end */
export function partsOf(text: string): string[] {
  const parts = text.trim().split(/\s*,\s*/).filter(Boolean);
  return parts.length > 1 && /^(?:finland|suomi)$/i.test(parts.at(-1)!) ? parts.slice(0, -1) : parts;
}
/** "Helsinki, Espoo and Vantaa", as the answers call them */
function isAll(parts: string[]): boolean {
  const cities = parts.flatMap((p) => p.split(/(?:^|\s+)(?:and|ja|och|&)\s+/)).filter(Boolean).map(cityOf);
  return !cities.includes(undefined) && new Set(cities).size === CITIES.length;
}

/** Undefined for all three cities. Any other place is refused: an empty list would say that there's nothing on. */
export function areaAsked(text: string | null | undefined): Area | undefined {
  const parts = partsOf(text ?? "");
  if (!parts.length || isAll(parts) || (parts.length === 1 && ALL.test(parts[0]!.toLowerCase()))) return undefined;
  const [first = "", second] = parts;
  const city = cityOf(first);
  if (parts.length === 1 && city) return { city };
  const within = second === undefined ? "Helsinki" : cityOf(second);
  const said = first.toLowerCase();
  const district = within === "Helsinki" && parts.length <= 2 ? DISTRICTS.find((d) => d.toLowerCase() === said) : undefined;
  if (district) return { city: "Helsinki", district };
  const close = within === "Helsinki" && said.length > 3 ? DISTRICTS.filter((d) => d.toLowerCase().split(/[- ]/).includes(said)) : [];
  if (close.length) throw new Tell(`"${first}" is several districts of Helsinki in the data. Ask for one of them: ${close.join(", ")}.`);
  throw new Tell(`"${(text ?? "").trim().slice(0, 40)}" isn't covered, so this says nothing about what's on there. This server knows Helsinki, Espoo and Vantaa, and the districts of Helsinki, such as Kallio. In Espoo and Vantaa only the whole city can be asked for.`);
}
