/**
 * The own pages of theatres, small museums and a parish, imitated: invented events in the
 * shapes that the pages had on 25 December 2026. Each has something far from the coming weekend
 * from the start, because none of the real ones is ever empty.
 */
import { addDays, type Day } from "../../src/when.ts";
import { label, utcOf } from "./samples.ts";
import type { Instead } from "./hosts.ts";

export interface Show {
  name: string;
  text?: string;
  /** As the page writes it: "24.2.–20.3.2027" */
  days?: string;
  day?: Day;
  from?: string;
  to?: string;
  lastDay?: Day;
  kind?: string;
  place?: string;
  city?: string;
  price?: string;
  slug?: string;
  age?: string;
}
export interface Programme {
  shows: { name: string; from: Day; to: Day; times: Record<number, string[]> }[];
  exceptions: { name: string; shows: string[]; from: Day; to: Day; times: Record<number, string[]> }[];
  closed: Day[];
}
export type Place = "sampo" | "raatikko" | "kapsakki" | "cirko" | "merkki" | "ilmailu" | "teatterimuseo" | "church" | "hurjaruuth" | "svenska" | "netticket";
export type Places = Record<Place, Show[]> & { heureka: Programme };

export const PLACES: Record<string, Place | "heureka"> = {
  "nukketeatterisampo.fi": "sampo",
  "www.raatikko.fi": "raatikko",
  "kapsakki.fi": "kapsakki",
  "cirko.fi": "cirko",
  "merkkiin.fi": "merkki",
  "ilmailumuseo.fi": "ilmailu",
  "teatterimuseo.fi": "teatterimuseo",
  "kirkkovantaalla.fi": "church",
  "hurjaruuth.fi": "hurjaruuth",
  "svenskateatern.fi": "svenska",
  "www.netticket.fi": "netticket",
  "www.heureka.fi": "heureka",
};

export function places(today: Day): Places {
  const [past, far] = [addDays(today, -30), addDays(today, 200)];
  return {
    sampo: [{ name: "Keksitty karhu", day: far, from: "18:00", price: "15,00&euro; - 20,00&euro;", text: "Nukkeja." }],
    raatikko: [{ name: `Hattu ${label(far)} klo 9`, day: far, from: "09:00", to: "10:00", price: "19,50&euro;" }],
    kapsakki: [{ name: "Aikuisten ilta", days: label(far), kind: "Konsertti", text: "Lauluja." }],
    cirko: [{ name: "Ryhmä: Kausi", day: far, from: "19:00", kind: "Kausiohjelma" }],
    merkki: [{ name: "Vanha kierros", day: past, from: "15:00", to: "16:00", text: "Museokierros." }],
    ilmailu: [{ name: "Talven aukioloajat", day: past }],
    teatterimuseo: [{ name: "Ilmainen ilta", days: label(past), text: "Museoon ilmaiseksi." }],
    church: [{ name: "Perhekirkko", day: far, from: "16:00", place: "Mallilan kirkko" }],
    hurjaruuth: [{ name: "Vanha esitys", days: `${label(addDays(past, -9))}–${label(past)}`, age: "3-v. alkaen" }],
    svenska: [{ name: "Hösten", days: `${label(past)} &#8211; ${label(far)}`, text: "En svart komedi." }],
    netticket: [{ name: "Laulu", days: label(far), place: "Teatteri Vantaa" }],
    heureka: { shows: [{ name: "Vanha näytös", from: past, to: past, times: {} }], exceptions: [], closed: [] },
  };
}

const html = (body: string): Instead => ({ headers: { "Content-Type": "text/html; charset=UTF-8" }, body: `<!doctype html><html><head><title>Sivu</title></head><body><nav><a href="/">Etusivu</a></nav>${body}</body></html>` });
const json = (value: unknown, status = 200): Instead => ({ status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
const slug = (s: Show): string => s.slug ?? s.name.toLowerCase().replace(/[^a-z]+/g, "-");
const short = (day: Day): string => label(day).replace(/\d{4}$/, "");

export function placePage(name: Place | "heureka", all: Places, url: URL): Instead | undefined {
  const { pathname, origin, searchParams: q } = url;
  const at = (path: string) => pathname === path;
  switch (name) {
    case "heureka":
      return at("/pages/tapahtumakalenteri") ? heureka(all.heureka) : undefined;
    case "sampo":
    case "raatikko":
      return calendar(all[name], url);
    case "kapsakki": {
      const show = all.kapsakki.find((s) => at(`/ohjelma/${slug(s)}/`));
      if (show) {
        const rows = [show.from, show.to].filter((t) => t !== undefined).map((t) => `<div class="block-events__item"> <div class="date"> <div> <span>La ${show.days}</span> <span>${t.replace(":", ".")}</span> </div> </div> <div class="location"> </div> </div>`);
        return html(`<span class="field-content"> <span class="field-label">Liput</span> <span class="field-value">${show.price}</span> </span> <span class="field-content"> <!-- <span class="field-label">Liput</span> --> <span class="field-value">Ikäsuositus ${show.age}</span> </span><h2>Tulevat esitykset</h2>${rows.join("")}`);
      }
      if (!at("/ohjelmisto-liput/")) return undefined;
      return html(`<select><option value="Lastenesitys">Lastenesitys</option></select>${all.kapsakki.map((s) => `<div class="block-artists__item"> <a href="${origin}/ohjelma/${slug(s)}/"> <div class="cats"> <div class="cat"> <span>${s.kind ?? "Lastenesitys"}</span> </div> </div> <div class="dates"><div class="artist-dates">${s.days}</div></div> <h3> <svg></svg><span class="hyphen">${s.name}</span> </h3> <div class="description">${s.text ?? ""}</div> </a></div>`).join("\n")}`);
    }
    case "cirko": {
      if (!at("/ohjelmisto/")) return undefined;
      // Its shows are in the order of their first days
      const names = [...new Set(all.cirko.toSorted((a, b) => a.day!.localeCompare(b.day!)).map((s) => s.name))];
      return html(names.map((n) => {
        const of = all.cirko.filter((s) => s.name === n);
        return `<a href="${origin}/esitys/${slug(of[0]!)}/" class="list-item" > <div class="img "></div> <div class="details"> <span class="cats">\n   ${of[0]!.kind ?? "CirkOtus"}   </span> <h2>${n}</h2> <ul class="events"> ${of.map((s) => `<li> <span class="date">${short(s.day!)}</span> <span class="time">klo ${s.from}</span> </li>`).join(" ")} </ul> </div> </a>`;
      }).join("\n"));
    }
    case "merkki":
      if (!at("/tapahtumat/")) return undefined;
      return html(all.merkki.map((s, i) => `<div id="post-${i + 1}" class="post-${i + 1} tapahtuma type-tapahtuma"><a href="${origin}/tapahtumat/${slug(s)}/"><img alt=""></a><h2><a href="${origin}/tapahtumat/${slug(s)}/">${s.name}</a></h2> <span class="event-date">${label(s.day!)} klo ${s.from!.replace(":", ".")}–${s.to!.replace(":", ".")}</span> / <span class="event-place">Museo</span> <div class="entry-excerpt"> <p>${s.text ?? ""}</p> <p class="read-more"><a href="#">Lue lisää</a></p></div></div>`).join("\n"));
    case "ilmailu": {
      if (!at("/tulevat-tapahtumat/")) return undefined;
      const loose = (day: Day) => day.split("-").map(Number).join("-");
      // Each one twice, with line breaks within the text and a comma before the end
      return html(`<script type="application/ld+json" class="yoast-schema-graph">{"@graph":[{"@type":"WebPage","name":"Tapahtumat"}]}</script>${[...all.ilmailu, ...all.ilmailu].map((s) => `<div><script type="application/ld+json">{ "@context": "http://schema.org",\n "@type": "Event",\n "name": "${s.name}", "startDate": "${loose(s.day!)}T10-10-00-00", "endDate": "${loose(s.lastDay ?? s.day!)}T17-17-00-00", "image":"${origin}/kuva.jpg", "description":"${s.text ?? ""}\n\n", }</script></div>`).join("\n")}`);
    }
    case "teatterimuseo":
      if (!at("/ajankohtaista/tapahtumat/")) return undefined;
      return html(all.teatterimuseo.map((s) => `<a href="${origin}/tapahtuma/${slug(s)}/" class="card card-horizontal d-flex" data-aos="fade-up"> <div class="card-badge card-badge-x">${s.kind ? `${s.kind}<br>` : ""}${s.days}</div> <h2 class="card-title">${s.name}</h2> <p class="card-text">${s.text ?? ""}</p> </a>`).join("\n"));
    case "church": {
      const page = Number(/^\/tapahtumahaku\/(?:sivu\/(\d+)\/)?$/.exec(pathname)?.[1] ?? (at("/tapahtumahaku/") ? 1 : 0));
      if (!page) return undefined;
      const [from, to] = [q.get("filter_start_date")!, q.get("filter_end_date")!];
      const on = all.church.filter((s) => s.day! <= to && (s.lastDay ?? s.day!) >= from).toSorted((a, b) => a.day!.localeCompare(b.day!));
      const time = (t: string, said: string) => `<time datetime="${t}">${said}</time>`;
      const rows = on.slice((page - 1) * 10, page * 10).map((s) => `<article class="d-flex content-listing-pwd_event__article"> <header> <span class="font-size--14"> Mallilan seurakunta </span> <h2 class="m-0 title"> <a href="${origin}/tapahtumahaku/${s.slug ?? slug(s)}/" rel="bookmark"> ${s.name} </a> </h2> ${s.text ? `<p class="content-listing-pwd_event__post-excerpt mt-0"> ${s.text} </p>` : ""} <div class="event__meta"> <svg></svg> <ul><li>${time(s.day!, label(s.day!))} ${s.from ? time(s.from, s.from) : ""}${s.lastDay ? time(s.lastDay, label(s.lastDay)) : ""}${s.to ? `&ndash;${time(s.to, s.to)}` : ""}</li></ul> </div> <div class="event__meta"> <svg></svg> <span>${s.place ?? "Mallilan kirkko"}</span> </div> </header> </article>`);
      const more = on.length > page * 10 ? `<a href="/tapahtumahaku/sivu/${page + 1}/?${q}">${page + 1}</a>` : "";
      return html(`<form id="tax-filters" data-filters-active="${q.get("filter_pwd_events_target_group[]") === "1750"}"></form>${rows.join("") || "<p>Ei hakutuloksia</p>"}${more}`);
    }
    case "hurjaruuth":
      if (!at("/ohjelmisto/")) return undefined;
      return html(`${all.hurjaruuth.map((s) => `<article class="md:col-span-6 show-card group"> <a href="${origin}/esitys/${slug(s)}/"></a> ${s.days ? `<p class="font-heading text-gray-500">${s.days}</p>` : ""} <h3 class="h4"> <a href="${origin}/esitys/${slug(s)}/"> ${s.name} </a> </h3> <p class="excerpt">${s.text ?? ""}</p> <div class="show-info"> <p><span class="font-heading">Ikäsuositus:</span> ${s.age}</p> <p><span class="font-heading">Paikka:</span> ${s.place ?? "Näyttämö"}</p> </div> </article>`).join("\n")}<h2>Menneet esitykset</h2><div><p class="font-heading">1.1.–2.1.2020</p><h3><a href="${origin}/esitys/mennyt/">Mennyt</a></h3></div>`);
    case "svenska":
      if (!at("/repertoar/")) return undefined;
      return html(all.svenska.map((s) => `<div class="card show-card"> <h3 class="post-title"><a href="${origin}/repertoar/${slug(s)}/">${s.name}</a></h3> <div class="excerpt">${s.text ?? ""}</div> <span class="date-range"> ${s.days} </span> <span class="venue">Stora scenen</span> </div>`).join("\n"));
    case "netticket":
      if (!at("/lapset")) return undefined;
      return html(`<ul class="event-item-list">${all.netticket.map((s, i) => `<li data-id="${i + 1}"> <a class="event-image" href="${origin}/${slug(s)}"><img></a> <p class="event-date">${s.days}</p> <a class="event-name" href="${origin}/${slug(s)}" tabindex="-1">${s.name}</a> <p class="event-organizer"><a href="${origin}/x">${s.place}</a></p> </li>`).join("")}</ul>`);
  }
}

function calendar(all: Show[], { pathname, origin, searchParams: q }: URL): Instead | undefined {
  const PATH = "/wp-json/tribe/events/v1/events";
  const row = (s: Show, i: number) => {
    const [start, end] = [[s.day!, s.from], [s.lastDay ?? s.day!, s.to ?? s.from]].map(([d, t]) => utcOf(d!, t!).replace("T", " ").replace("Z", ""));
    return { id: 100 + i, url: `${origin}/tapahtuma/${100 + i}/`, title: s.name, description: `<p>${s.text ?? ""}</p>`, all_day: false, start_date: `${s.day} ${s.from}:00`, end_date: `${s.lastDay ?? s.day} ${s.to ?? s.from}:00`, utc_start_date: start, utc_end_date: end, cost: s.price ?? "", venue: s.place === "" ? [] : { venue: s.place ?? "Näyttämö", city: s.city ?? (origin.includes("raatikko") ? "Vantaa" : "Helsinki") } };
  };
  const rows = all.map(row);
  const one = /\/events\/(\d+)$/.exec(pathname)?.[1];
  if (one) return rows[Number(one) - 100] ? json(rows[Number(one) - 100]) : json({ code: "event-not-found" }, 404);
  if (pathname !== PATH) return undefined;
  const on = all.flatMap((s, i) => (s.day! <= q.get("end_date")! && (s.lastDay ?? s.day!) >= q.get("start_date")! ? [rows[i]!] : [])).toSorted((a, b) => a.utc_start_date!.localeCompare(b.utc_start_date!));
  const [size, page] = [Number(q.get("per_page")), Number(q.get("page") ?? 1)];
  if (!on.length) return json({ events: [], total: 0, total_pages: 0 });
  return json({ events: on.slice((page - 1) * size, page * size), total: on.length, total_pages: Math.ceil(on.length / size) });
}

const WEEKDAYS = ["maanantai", "tiistai", "keskiviikko", "torstai", "perjantai", "lauantai", "sunnuntai"];
function heureka({ shows, exceptions, closed }: Programme): Instead {
  const times = (t: Record<number, string[]>) => `ajat: {\n ${WEEKDAYS.map((d, i) => `${d}: [\n ${t[i] ? JSON.stringify(t[i]).slice(1, -1) : ""}\n ]`).join(",\n ")}\n }`;
  // An exception holds a copy of its shows, with names in quotes
  const copy = (names: string[]) => JSON.stringify(shows.filter((s) => names.includes(s.name)).map((s) => ({ alkamispaiva: s.from, lauantai: ["01.11"], nimi: s.name, paattymispaiva: s.to, sunnuntai: ["01.11"] }))).replaceAll("/", "\\/");
  return html(`<script>
  // window.eventCalendarData is filled here
  window.eventCalendarData = [
    ${shows.map((s) => `{\n nimi: ${JSON.stringify(s.name)},\n kuva: "\\/\\/x\\u0026width=400",\n kategoria: "Esitys",\n koko_paiva: null,\n alkamispaiva: "${s.from}",\n paattymispaiva: "${s.to}",\n tapahtumasivu: null,\n ${times(s.times)}\n }`).join(",\n")}
  ];
  window.eventExceptionsData = [
    ${exceptions.map((e) => `{\n nimi: ${JSON.stringify(e.name)},\n alkaa: "${e.from}",\n paattyy: "${e.to}",\n appliesToEvents: ${JSON.stringify(e.shows)},\n tapahtumat: ${copy(e.shows)},\n ${times(e.times)}\n }`).join(",\n")}
  ];
  window.disabledHolidays = [${closed.map((d) => `"${d}", `).join(", ")}];
  window.disabledHolidays = window.disabledHolidays.filter(Boolean);
  document.addEventListener("x", () => window.eventExceptionsData.filter((ex) => ex.appliesToEvents.includes(1)));
  </script>`);
}
