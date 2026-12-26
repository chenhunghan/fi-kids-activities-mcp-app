/** Invented events, places and posts, in the shapes that the real ones had on 25 December 2026 (docs/sources.md). */
import { addDays, clock, dateOf, type Day, weekday } from "../../src/when.ts";

type Text = Record<string, string> | null;
export interface RawEvent {
  id: string;
  name: Text;
  short_description: Text;
  description: Text;
  start_time: string | null;
  end_time: string | null;
  location: Record<string, unknown> | null;
  keywords: { "@id": string }[];
  audience: { "@id": string }[];
  offers: { is_free: boolean; price: Text; description: Text; info_url: Text }[];
  super_event: { "@id": string } | null;
  super_event_type: string | null;
  event_status: string;
  data_source: string;
  audience_min_age: number | null;
  audience_max_age: number | null;
  hobby_categories?: { "@id": string }[];
  [other: string]: unknown;
}

/** A clock in Finland as the services write it: UTC with a Z */
export function utcOf(day: Day, time: string): string {
  for (const offset of ["+03:00", "+02:00"]) {
    const at = Date.parse(`${day}T${time}:00${offset}`);
    if (dateOf(at) === day && clock(at) === time) return new Date(at).toISOString().replace(".000Z", "Z");
  }
  throw new Error(`No such time: ${day} ${time}`);
}

const API = { helsinki: "https://api.hel.fi/linkedevents/v1", espoo: "https://espooevents.example/api/events/v1" } as const;
export type City = keyof typeof API;
const link = (city: City, kind: string, id: string) => ({ "@id": `${API[city]}/${kind}/${id}/?format=json` });

const PLACES: Record<string, [id: string, name: string, muni: string, district?: string, part?: string]> = {
  library: ["test:1", "Mallikirjasto", "Helsinki", "Kallio", "Linjat"],
  playground: ["test:2", "Leikkipuisto Esimerkki", "Helsinki", "Vuosaari", "Kallahti"],
  theatre: ["test:3", "Teatteri Keksitty", "Helsinki", "Kampinmalmi", "Kamppi"],
  vantaa: ["test:4", "Mallilan kirjasto", "Vantaa"],
  museum: ["test:5", "Museo Kuvitelma", "Espoo"],
  hall: ["test:6", "Esimerkkihalli", "Espoo"],
};

export interface Made {
  id?: string;
  name?: string | Text;
  short?: string;
  text?: string;
  day: Day;
  /** Without it, the entry has only a date */
  from?: string;
  to?: string | null;
  lastDay?: Day;
  place?: keyof typeof PLACES | null;
  keywords?: string[];
  prices?: (string | null)[];
  free?: boolean;
  ages?: [number | null, number | null];
  series?: string;
  kind?: string;
  status?: string;
  hobby?: boolean;
  source?: string;
  more?: Record<string, unknown>;
}

let count = 0;
export function eventIn(city: City, m: Made): RawEvent {
  const { name = "Keksitty tapahtuma", place = city === "espoo" ? "museum" : "library", keywords = [city === "espoo" ? "espoo:a1" : "yso:p4354"], prices = [], ages = [null, null] } = m;
  const end = m.lastDay ?? m.day;
  const source = m.source ?? (city === "espoo" ? "espooevents" : "helsinki");
  const at = place === null ? undefined : PLACES[place]!;
  return {
    id: m.id ?? `${source}:made${++count}`,
    name: typeof name === "string" ? { fi: name } : name,
    short_description: m.short === undefined ? null : { fi: m.short },
    description: m.text === undefined ? null : { fi: m.text },
    start_time: m.from ? utcOf(m.day, m.from) : m.day,
    end_time: m.to === null ? null : m.to ? utcOf(end, m.to) : end,
    location: at
      ? {
          id: at[0],
          name: { fi: at[1] },
          street_address: { fi: "Keksitynkatu 1" },
          postal_code: "00000",
          address_locality: { fi: at[2] },
          divisions: [["muni", at[2]], ["district", at[3]], ["sub_district", at[4]]].filter(([, n]) => n).map(([type, n]) => ({ type, name: { fi: n } })),
        }
      : null,
    keywords: keywords.map((k) => link(city, "keyword", k)),
    audience: [],
    offers: [...(m.free ? [null] : []), ...prices].map((price) => ({ is_free: m.free === true && price === null, price: price === null ? null : { fi: price }, description: null, info_url: null })),
    super_event: m.series ? link(city, "event", m.series) : null,
    super_event_type: m.kind ?? null,
    event_status: m.status ?? "EventScheduled",
    data_source: source,
    audience_min_age: ages[0],
    audience_max_age: ages[1],
    ...(city === "espoo" && { hobby_categories: m.hobby ? [link(city, "hobbycategory", "hobbies:1")] : [] }),
    ...m.more,
  };
}

const course = (m: Made): RawEvent => eventIn("helsinki", { ...m, source: "harrastushaku", more: { type_id: "Course", ...m.more } });

/** The Saturday that the made-up events are on: on a weekend, the next one */
export const saturdayFor = (today: Day): Day => addDays(today, 5 - weekday(today) + (weekday(today) > 4 ? 7 : 0));

/** A few of each kind, around the weekend that's coming after a day */
export function cityEvents(today: Day): Record<City, RawEvent[]> {
  // The weekend after this one, on a weekend: then it's whole
  const saturday = saturdayFor(today);
  const sunday = addDays(saturday, 1);
  return {
    helsinki: [
      eventIn("helsinki", { id: "helsinki:sleigh", name: "Keppihevosajelua", day: saturday, from: "12:00", to: "16:00", free: true }),
      eventIn("helsinki", { id: "helsinki:story", name: { fi: "Satutunti", en: "Story time" }, day: sunday, from: "10:30", to: "11:00", free: true, ages: [3, 6], keywords: ["yso:p13050"], short: "Satuja ja lauluja." }),
      eventIn("helsinki", { id: "helsinki:show", name: "Nukketeatteri: Keksitty kettu", day: saturday, from: "15:00", to: null, place: "theatre", keywords: ["yso:p2625"], prices: ["18 €"], short: "Esitys koko perheelle.", source: "lippupiste" }),
      eventIn("helsinki", { id: "helsinki:talk", name: "Luento verotuksesta", day: saturday, from: "15:00", to: "17:00", keywords: ["yso:p2625"], short: "Aikuisille." }),
      eventIn("helsinki", { id: "helsinki:play1", name: "Perhekerho", day: saturday, from: "09:30", to: "11:30", place: "playground", keywords: ["yso:p8105"], free: true, series: "helsinki:playseries" }),
      eventIn("helsinki", { id: "helsinki:playseries", name: "Perhekerho", day: addDays(saturday, -90), lastDay: addDays(saturday, 90), from: "09:30", to: "11:30", place: "playground", kind: "recurring" }),
      eventIn("helsinki", { id: "helsinki:expo", name: "Satukone", day: addDays(saturday, -40), lastDay: addDays(saturday, 12), place: "theatre", free: true }),
      eventIn("helsinki", { id: "helsinki:reading", name: "Lukukoira", day: saturday, from: "13:00", to: "14:15", place: "vantaa", free: true, ages: [7, null] }),
      course({ id: "harrastushaku:1", name: "Keksitty sirkuskoulu ke", day: addDays(saturday, 18), lastDay: addDays(saturday, 130), from: "16:30", to: "17:30", ages: [7, 9], prices: ["95 €"], more: { enrolment_start_time: utcOf(addDays(saturday, 9), "09:00") } }),
      course({ id: "harrastushaku:2", name: "Sählykerho", day: addDays(saturday, -120), lastDay: addDays(saturday, 150), from: "15:00", to: "16:00", place: "playground", ages: [10, 12], free: true, more: { enrolment_end_time: utcOf(addDays(saturday, -100), "09:00") } }),
      course({ id: "harrastushaku:3", name: "Kuorolaulua aikuisille", day: addDays(saturday, 10), lastDay: addDays(saturday, 100), from: "18:00", ages: [18, 99] }),
      eventIn("helsinki", { id: "espoo_le:copy", name: "Työpaja: koristeita", day: sunday, from: "11:30", to: "13:30", source: "espoo_le", place: "museum" }),
    ],
    espoo: [
      eventIn("espoo", { id: "espooevents:workshop", name: { fi: "Työpaja: koristeita", en: "Workshop: decorations" }, day: sunday, from: "11:30", to: "13:30", prices: ["Osallistuminen museon pääsylipulla. 6 € / 3 €."], text: "<p>Tehdään <b>koristeita</b> pahvista &amp; paperista.</p><p>Tervetuloa!</p>", short: "Koristeita.", more: { info_url: { fi: "https://museo.example/tyopaja" }, provider: { fi: "Museo Kuvitelma" } } }),
      eventIn("espoo", { id: "espooevents:pool1", name: "Vesirata", day: saturday, from: "10:00", to: "15:00", place: "hall", series: "espooevents:pool" }),
      eventIn("espoo", { id: "espooevents:pool2", name: "Vesirata", day: sunday, from: "10:00", to: "15:00", place: "hall", series: "espooevents:pool" }),
      eventIn("espoo", { id: "espooevents:lesson", name: "Pianotunnit", day: addDays(saturday, -100), lastDay: addDays(saturday, 130), hobby: true }),
      eventIn("espoo", { id: "espooevents:off", name: "PERUTTU: Lumilinna", day: saturday, from: "11:00", to: "12:00", status: "EventCancelled" }),
      eventIn("espoo", { id: "espooevents:lights", name: "Lyhtyjen niitty", day: addDays(saturday, -10), lastDay: addDays(saturday, 5), free: true }),
    ],
  };
}

export interface RawPost {
  id: number;
  /** Published, or changed */
  at: string;
  slug: string;
  title: string;
  text: string;
  /** For a museum's own events */
  dates?: { day: Day; from?: string; to?: string; lastDay?: Day; schedule?: [label: string, times: string][] }[];
}
const TWO_DAYS = 2 * 86_400_000;
export type Venue = "ham" | "amosrex" | "heureka" | "korkeasaari" | "ateneum" | "kiasma";

export function posts(today: Day): Record<Venue, RawPost[]> {
  const saturday = saturdayFor(today);
  const recent = new Date(Date.parse(utcOf(today, "12:00")) - TWO_DAYS).toISOString().slice(0, 19);
  const old = `${addDays(today, -200)}T09:00:00`;
  return {
    ham: [
      { id: 501, at: recent, slug: "lapsen-kanssa", title: "Lapsen kanssa -taidepaja: Linnat", text: "Maalataan yhdessä. Osallistumismaksu 10 euroa.", dates: [{ day: saturday, from: "12:30", to: "14:30" }] },
      { id: 502, at: recent, slug: "opastus", title: "Yleisöopastus", text: "Opastus näyttelyyn.", dates: [{ day: saturday, from: "13:00" }] },
      { id: 503, at: old, slug: "sormivarit", title: "Vauvojen sormivärit", text: "Vauvoille.", dates: [{ day: addDays(saturday, 7), lastDay: addDays(saturday, 21), schedule: [7, 21].map((n) => [label(addDays(saturday, n)), "12.00-13.00 ja 15.00-16.00"]) }] },
    ],
    amosrex: [
      { id: 601, at: recent, slug: "leikki", title: "Let&#8217;s play!", text: "museo ja sisäpiha Koko perheen tapahtuma.", dates: [{ day: addDays(saturday, 1), from: "13:00" }] },
      { id: 602, at: old, slug: "vanha", title: "Vanha tapahtuma", text: "Oli kerran.", dates: [] },
    ],
    heureka: [{ id: 1, at: recent, slug: "joululoma", title: "Loma tiedekeskuksessa", text: "Tekemistä koko perheelle 26.12. alkaen." }],
    korkeasaari: [{ id: 1, at: recent, slug: "norppa", title: "Keksityn norpan kirje", text: "Kalaa on hyvin &amp; naapurit mukavia." }],
    ateneum: [{ id: 1, at: old, slug: "ohjelma", title: "Kevään ohjelma", text: "Maaliskuussa on lasten lauantai." }],
    kiasma: [{ id: 1, at: recent, slug: "nayttelyt", title: "Tulevat näyttelyt", text: "Veistoksia, joiden sisällä voi kontata." }],
  };
}
/** "9.1.2027" */
export const label = (day: Day): string => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.${day.slice(0, 4)}`;

export interface RawMuseum {
  id: number;
  name: string;
  museum: string;
  text: string;
  days: string;
}
/** On Museot.fi's page for families */
export function museums(today: Day): RawMuseum[] {
  const saturday = saturdayFor(today);
  const span = (first: Day, last = first) => `${label(first)} - ${label(last)}`;
  return [
    { id: 701, name: "Perhetapahtuma: Keksitty", museum: "Helsingin Taidehalli", text: "Ty&ouml;paja koko perheelle...", days: span(saturday) },
    { id: 702, name: "Työpaja – koristeita!", museum: "Espoon Museo Kuvitelma", text: "Sama kuin kaupungin datassa.", days: span(addDays(saturday, 1)) },
    { id: 703, name: "Otuspolku", museum: "Suomen Ilmailumuseo", text: "Polku.", days: span(addDays(saturday, -20), addDays(saturday, 11)) },
    { id: 704, name: "Lasten päivä muualla", museum: "Porin taidemuseo", text: "Kaukana.", days: span(saturday) },
    { id: 705, name: "Koko kauppa -20 %", museum: "Suomen Ilmailumuseo", text: "Ale.", days: span(saturday) },
    { id: 706, name: "Vauvojen aamu", museum: "HAM Helsingin taidemuseo", text: "Sen omilla sivuilla.", days: span(saturday) },
  ];
}

export interface RawUnit {
  id: number;
  name: Text;
  services: number[];
  distance: number;
  street_address: Text;
  www: Text;
  municipality: string;
  connections: { section_type: string; name: Text; www: null }[];
  observations: { property: string; time: string; name: Text }[];
  /** What the opening hours service has: undefined when it doesn't know the place */
  open?: [from: string | null, to: string | null, state: string][];
}
/** The Service Map's places */
export function units(today: Day): RawUnit[] {
  const unit = (id: number, name: string, services: number[], distance: number, more: Partial<RawUnit> & { hours?: string } = {}): RawUnit => {
    const { hours, ...rest } = more;
    return { id, name: { fi: name }, services, distance, street_address: { fi: `Keksitynkatu ${id}` }, www: { fi: `https://paikat.example/${id}` }, municipality: "helsinki", connections: [{ section_type: "PHONE_OR_EMAIL", name: { fi: "Puhelin" }, www: null }, ...(hours ? [{ section_type: "OPENING_HOURS", name: { fi: hours }, www: null }] : [])], observations: [], ...rest };
  };
  const seen = (day: Day, fi: string, en: string) => [{ property: "ice_skating_field_condition", time: `${day}T07:11:43.834981+0200`, name: { fi, en } }];
  return [
    unit(1, "Leikkipuisto Esimerkki", [475, 9], 251.4, { open: [["09:00:00", "17:00:00", "open"]] }),
    unit(2, "Mallikirjasto", [813], 420, { open: [["08:00:00", "10:00:00", "self_service"], ["10:00:00", "18:00:00", "open"]], hours: "ma-pe 8-20" }),
    unit(3, "Toinen kirjasto", [813], 1810, { open: [[null, null, "closed"]] }),
    unit(4, "Keksitty uimahalli", [729, 350], 1330, { open: [], hours: `Aukioloajat:\n– ma-pe 6.30-21.00\nJoulu: ${label(addDays(today, -1))} - ${label(addDays(today, 1))} suljettu` }),
    unit(5, "Keksitty uimahalli / Sali", [729], 1331, { street_address: { fi: "Keksitynkatu 4" }, www: { fi: "https://paikat.example/4" } }),
    unit(6, "Mallikenttä / Luistelukenttä", [406], 700, { observations: seen(addDays(today, -1), "Jäädytys aloitettu", "Freezing started") }),
    unit(7, "Vanha kenttä", [406], 900, { observations: seen(addDays(today, -400), "Suljettu", "Closed"), www: null }),
    unit(8, "Kahluuallas Keksitty", [238], 300),
    unit(9, "Pieni leikkipaikka", [389], 90),
    unit(10, "Nuorisotalo Kuvitelma", [468], 2500, { municipality: "espoo" }),
    unit(11, "Pulkkamäki", [1083], 8000, { municipality: "vantaa" }),
  ];
}
