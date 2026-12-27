/**
 * Museot.fi's page for families: children's events at museums in the whole
 * country, with their days and without times. It names the museum but not the
 * town, so only museums that are known to be in the capital region are taken.
 */
import type { CityName } from "../areas.ts";
import { cut, plain } from "../text.ts";
import { type Event, sayTimes, saysOff } from "./events.ts";
import { type Gate, HOUR, type Service } from "./gate.ts";
import { spanIn } from "./page.ts";
import type { Found, Reader } from "./reader.ts";

export const MUSEOT: Service = { id: "museot", name: "Museot.fi", most: 12, alike: true };
const SITE = "https://museot.fi";
const LIMITS = { ms: 10_000, bytes: 3_000_000 };

/** A word or more of the name that the page gives. HAM and Amos Rex aren't here: they're read from their own sites, with times */
const MUSEUMS: Record<CityName, string[]> = {
  Helsinki: ["Merkki", "Taidehalli", "Teatterimuseo", "TAHTO", "Ateneumin taidemuseo", "Kiasma", "Suomenlinna-museo", "Arkkitehtuuri- ja designmuseo", "Suomen kansallismuseo", "Luonnontieteellinen museo", "Sinebrychoffin taidemuseo", "Tekniikan museo", "Suomen valokuvataiteen museo", "Didrichsenin taidemuseo", "Villa Gyllenberg", "Hakasalmen huvila", "Ratikkamuseo", "Seurasaaren ulkomuseo"],
  Espoo: ["Talomuseo Glims", "KAMU", "Museo Leikki", "EMMA", "Suomen kello- ja korumuseo Kruunu", "Gallen-Kallelan Museo"],
  Vantaa: ["Suomen Ilmailumuseo", "Håkansbölen kartanomuseo", "Taidemuseo Artsi", "Tiedekeskus Heureka"],
};
const BY_NAME: [RegExp, CityName][] = [
  [/^Helsingin /, "Helsinki"],
  [/^Espoon /, "Espoo"],
  [/^Vantaan /, "Vantaa"],
  ...Object.entries(MUSEUMS).flatMap(([city, names]) => names.map((n): [RegExp, CityName] => [new RegExp(`(?<!\\p{L})${n}(?!\\p{L})`, "u"), city as CityName])),
];
const cityOf = (museum: string): CityName | undefined => BY_NAME.find(([name]) => name.test(museum))?.[1];

/** "Everything in the shop -20 %" is among the events too */
const OFFER = /[-–]\s?\d+\s?%/;

export function museotReader(gate: Gate): Reader {
  const all = (): Promise<Found> =>
    gate.keep(
      MUSEOT,
      "museot",
      async () => {
        const at = gate.now();
        const { body } = await gate.ask(MUSEOT, `${SITE}/lapsiperheille.php`, LIMITS);
        const events = new Map<string, Event>();
        let [read, odd] = [0, 0];
        // The same one can be on the page twice
        for (const [, number, row] of body.matchAll(/<a\b[^>]*\bhref="[^"]*[?&;]nayttely_id=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
          const text = (tag: string, name?: string): string => plain(new RegExp(`<${tag}\\b${name ? `[^>]*class="${name}"` : ""}[^>]*>([\\s\\S]*?)</${tag}>`).exec(row!)?.[1] ?? "");
          const [name, museum, days] = [text("h3"), text("p", "paikka"), spanIn(text("p", "ajankohta"))];
          if (!name || !museum || !days) {
            odd++;
            continue;
          }
          read++;
          const city = cityOf(museum);
          if (!city || OFFER.test(name)) continue;
          const id = `museot:${number}`;
          events.set(id, { id, name: { fi: name }, short: { fi: cut(text("p", "ingressi"), 300) }, place: museum, placeId: "", city, areas: [city.toLowerCase()], ...days, series: false, free: false, prices: [], paid: false, why: "keyword", link: `${SITE}/nayttelykalenteri/?nayttely_id=${number}`, ...(saysOff({ fi: name }) && { out: "off" as const }) });
        }
        // It always has some: without any, the page is made in another way now
        if (!read) throw gate.failed(MUSEOT, "answered with something this server doesn't understand");
        return { at, events: [...events.values()], missing: odd ? [`${odd} of Museot.fi's events couldn't be read.`] : [], broken: false };
      },
      () => 6 * HOUR,
    );
  return {
    prefixes: ["museot"],
    cities: ["Helsinki", "Espoo", "Vantaa"],
    districts: false,
    credit: "Museot.fi, a museum calendar",
    hours: 6,
    find: all,
    async one(id) {
      const { at, events } = await all();
      const event = events.find((e) => e.id === id);
      if (!event) return undefined;
      const { name, short, place, city, link, out } = event;
      return { at, details: { name, off: out === "off", when: [sayTimes(event)], series: false, where: `${place}, ${city}`, prices: [], free: false, paid: false, marked: "for families (Museot.fi)", ...(short.fi && { about: short.fi }), ...(link && { link }) } };
    },
  };
}
