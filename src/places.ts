/** kids_places: where to go near a district, and whether it's open on a day. */
import { CITIES, cityOf, partsOf } from "./areas.ts";
import { type Hours, type Kind, KINDS, linesFor, type Spot } from "./data/nearby.ts";
import type { Sources } from "./data/readers.ts";
import { type Point, points } from "./points.ts";
import { type Maybe, NAME, type SayRead, whyOf } from "./say.ts";
import { Tell } from "./tell.ts";
import { cut, quote } from "./text.ts";
import { dateOf, type Day, daysBetween, holidayOn, isDay, sayDay, sayLongDay, withYear } from "./when.ts";

export interface AskedPlaces {
  area?: Maybe<string>;
  kind?: Maybe<Kind>;
  day?: Maybe<string>;
}

const NAMES: Record<Kind, [heading: string, one: string]> = {
  playground: ["Playgrounds", "playground"],
  library: ["Libraries", "library"],
  pool: ["Swimming halls and pools", "pool"],
  rink: ["Outdoor rinks", "outdoor rink"],
  sledding_hill: ["Sledding hills", "sledding hill"],
  youth_centre: ["Youth centres", "youth centre"],
};
/** Of each kind, when all are asked for, and of one alone */
const [FEW, MANY] = [3, 12];
/** Opening hours further ahead are seldom known */
const MOST_AHEAD = 60;
const EXAMPLES = "Kallio, Tapiola or Tikkurila";

/** A district's own point. An address or another town is refused, and never sent anywhere. */
function pointOf(text: string): Point {
  const [name = "", inCity, ...more] = partsOf(text);
  if (!name) throw new Tell(`Near which district? For example ${EXAMPLES}. A district is enough: no address is needed.`);
  const whole = cityOf(name);
  if (whole && inCity === undefined) throw new Tell(`${whole} is too large for "near": ask with a district of it, for example ${points().filter((p) => p.city === whole && /^(Kallio|Lauttasaari|Vuosaari|Tapiola|Leppävaara|Matinkylä|Tikkurila|Myyrmäki|Korso)$/.test(p.name)).map((p) => p.name).join(", ")}.`);
  const city = inCity === undefined ? undefined : cityOf(inCity);
  const all = (inCity !== undefined && !city) || more.length ? [] : points().filter((p) => !city || p.city === city);
  const found = all.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  const close = name.length > 3 ? all.filter((p) => p.name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(p.name.toLowerCase())).slice(0, 8) : [];
  throw new Tell(`"${text.trim().slice(0, 40)}" isn't a district this server knows${close.length ? `. Did you mean ${close.map((p) => p.name).join(", ")}?` : `: it knows those of ${CITIES.join(", ")}, by their Finnish names, such as ${EXAMPLES}.`} No address is needed.`);
}

const far = (metres: number): string => (metres < 950 ? `${Math.max(1, Math.round(metres / 100)) * 100} m` : `${(metres / 1000).toFixed(1)} km`);

/** What a place's own text says of a day. When it can't be told for certain, more of it, and that it's unsure */
function inItsWords(text: string[], day: Day): string {
  const { lines, sure } = linesFor(text, day);
  const said = [...new Set(lines)].join("; ").replaceAll(":; ", ": ");
  if (!said) return "hours for this day not given: its text has hours only for other times";
  return sure ? `hours in its own words: ${quote(said, 140)}` : `hours in its own words, not clear for this day: ${quote(said, 300)}`;
}

/** The same house twice in the data is one place */
const once = (spots: Spot[]): Spot[] => spots.filter((s, i) => !s.address || spots.findIndex((o) => o.address === s.address && o.link === s.link) === i);

export async function places({ nearby }: Pick<Sources, "nearby">, asked: AskedPlaces, now: number, sayRead: SayRead): Promise<string> {
  const today = dateOf(now);
  const point = pointOf(asked.area ?? "");
  const day = asked.day || today;
  if (!isDay(day) || day < today || daysBetween(today, day) > MOST_AHEAD) throw new Tell(`${quote(day, 20)} isn't a day from today to ${MOST_AHEAD} days ahead. Give it as year-month-day. Today is ${withYear(today)}.`);
  const kind = asked.kind || undefined;
  const { at, spots, metres } = await nearby.near(point, kind);

  const summer = ["06", "07", "08"].includes(day.slice(5, 7));
  const groups = (kind ? [kind] : KINDS).map((k) => ({ kind: k, spots: once(spots.filter((s) => s.kinds.includes(k) && (summer || !s.paddling))).slice(0, kind ? MANY : FEW) }));
  const shown = groups.filter((g) => g.spots.length);
  const none = groups.filter((g) => !g.spots.length).map((g) => NAMES[g.kind][1]);

  let hours: Hours = {};
  let missing = "";
  const ids = [...new Set(shown.flatMap((g) => g.spots.map((s) => s.id)))];
  if (ids.length) {
    try {
      hours = await nearby.hours(ids, day);
    } catch (err) {
      missing = `NOT ALL: ${whyOf(err)} So the hours here are only the places' own texts, where they have one.`;
    }
  }
  const line = (s: Spot, k: Kind): string => {
    const open = hours[s.id] ?? (s.hours ? inItsWords(s.hours, day) : "hours not given");
    return `- ${[far(s.metres), cut(s.name, NAME) + (k === "playground" && s.staffed ? " (with staff)" : ""), cut(s.address, 60), open, (k === "rink" || k === "sledding_hill") && s.condition && `${sayDay(s.condition.day)}: ${quote(s.condition.text, 60)}`, s.link].filter(Boolean).join(" · ")}`;
  };
  const special = shown.some((g) => g.spots.some((s) => !hours[s.id] && s.hours)) && holidayOn(day);
  return [
    `Near ${point.name}, ${point.city}, with the hours of ${withYear(day)}. Distances are straight lines from the middle of the district.`,
    missing || false,
    ...shown.flatMap((g) => ["", `${NAMES[g.kind][0]}${g.kind === "playground" && !kind ? " with staff (ask for playground to get the others)" : ""}:`, ...g.spots.map((s) => line(s, g.kind))]),
    "",
    none.length > 0 && `In the data no ${none.join(", no ")} within ${far(metres)}.`,
    [
      shown.some((g) => g.kind === "rink" || g.kind === "sledding_hill") && `A rink or hill needs frost: its condition is there only when someone wrote it down in the last days, and without one it isn't known.`,
      special && `${sayLongDay(day)} is ${special}, a public holiday, and hours in a place's own words can be those of a usual day.`,
      "Hours can change: check the link before you go.",
      `Data: Service Map of Helsinki, Espoo and Vantaa, CC BY 4.0${ids.length && !missing ? ", and Helsinki's opening hours service" : ""}, ${sayRead(at, 1)}.`,
    ]
      .filter(Boolean)
      .join(" "),
  ]
    .filter((l, i, all) => l !== false && !(l === "" && all[i - 1] === ""))
    .join("\n");
}
