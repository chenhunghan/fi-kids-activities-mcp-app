/** The services of the two cities and the venues' sites, imitated. Each request is led here under the name it asked for. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { dateOf, type Day } from "../../src/when.ts";
import { PLACES, placePage, type Places, places } from "./places.ts";
import { type City, cityEvents, museums, posts, type RawEvent, type RawMuseum, type RawPost, type RawUnit, units, type Venue } from "./samples.ts";

export const HELSINKI = "api.hel.fi";
export const HAUKI = "hauki.api.hel.fi";
export const ESPOO = "api.espoo.fi";
export const MUSEOT = "museot.fi";
const VENUES: Record<string, Venue> = { "www.hamhelsinki.fi": "ham", "amosrex.fi": "amosrex", "www.heureka.fi": "heureka", "korkeasaari.fi": "korkeasaari", "ateneum.fi": "ateneum", "kiasma.fi": "kiasma" };
const KNOWN_IN_ESPOO = /^(espoo:[ap]\d+|yso:p4354)$/;

export interface Heard {
  method: string;
  host: string;
  path: string;
  headers: IncomingMessage["headers"];
}
export interface Instead {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

const json = (value: unknown, headers: Record<string, string> = {}): Instead => ({ headers: { "Content-Type": "application/json; charset=utf-8", ...headers }, body: JSON.stringify(value) });
const idIn = (link: { "@id": string }) => /\/([^/]+)\/\?format=json$/.exec(link["@id"])![1]!;
const wordpress = (day: Day) => day.replaceAll("-", "");

export class FakeHosts {
  cities: Record<City, RawEvent[]>;
  posts: Record<Venue, RawPost[]>;
  units: RawUnit[];
  museums: RawMuseum[];
  places: Places;
  heard: Heard[] = [];
  /** Another answer than the usual, for the tests of what goes wrong */
  instead: (heard: Heard) => Instead | "hang up" | undefined | Promise<Instead | "hang up" | undefined> = () => undefined;
  private server: Server | undefined;
  url = "";

  constructor(now = Date.now()) {
    this.cities = cityEvents(dateOf(now));
    this.posts = posts(dateOf(now));
    this.museums = museums(dateOf(now));
    this.units = units(dateOf(now));
    this.places = places(dateOf(now));
  }

  /** Whom it asked, in the order it asked */
  get asked(): string[] {
    return this.heard.map((h) => ({ [HELSINKI]: h.path.startsWith("/servicemap") ? "servicemap" : "helsinki", [HAUKI]: "hauki", [ESPOO]: "espoo", [MUSEOT]: "museot" })[h.host] ?? (h.host === "www.heureka.fi" && !h.path.startsWith("/blogs") ? "heurekaday" : (VENUES[h.host] ?? PLACES[h.host] ?? h.host)));
  }

  async start(): Promise<this> {
    this.server = createServer(this.handle).listen(0, "127.0.0.1");
    await new Promise((done) => this.server!.once("listening", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
  }

  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const heard: Heard = { method: String(req.method), host: String(req.headers["x-meant-for"] ?? req.headers.host), path: String(req.url), headers: req.headers };
    this.heard.push(heard);
    const other = await this.instead(heard);
    if (other === "hang up") return void req.socket.destroy();
    const { status = 200, headers = {}, body = "" } = other ?? this.usual(heard);
    // The cities don't pack their answers, the venues do
    const packed = !heard.host.startsWith("api.") && /\bgzip\b/.test(String(req.headers["accept-encoding"]));
    res.writeHead(status, { ...(packed && { "Content-Encoding": "gzip" }), ...headers }).end(packed ? gzipSync(body) : body);
  };

  usual({ host, path, method }: Pick<Heard, "host" | "path" | "method">): Instead {
    if (method !== "GET") return { status: 405 };
    const url = new URL(path, `https://${host}`);
    if (host === HELSINKI && url.pathname.startsWith("/linkedevents/v1/event/")) return this.city("helsinki", url);
    if (host === HELSINKI && url.pathname === "/servicemap/v2/unit/") return this.near(url.searchParams);
    if (host === HAUKI && url.pathname === "/v1/opening_hours/") return this.hours(url.searchParams);
    if (host === ESPOO && url.pathname.startsWith("/events/v1/event/")) return this.city("espoo", url);
    if (host === MUSEOT && url.pathname === "/lapsiperheille.php") return this.families();
    const venue = VENUES[host];
    const place = PLACES[host];
    return (venue && this.venue(venue, url)) ?? (place && placePage(place, this.places, url)) ?? { status: 404, body: "<!doctype html>" };
  }

  private city(city: City, { pathname, searchParams: q, href }: URL): Instead {
    const id = /\/event\/([^/]+)\/$/.exec(pathname)?.[1];
    if (id) {
      const found = this.cities[city].find((e) => e.id === id);
      return found ? json(found) : { ...json({ detail: "Not found." }), status: 404 };
    }
    // Courses are only there when they're asked for
    let all = this.cities[city].filter((e) => (e["type_id"] === "Course") === (q.get("event_type") === "Course"));
    if (q.get("super_event") === "none") all = all.filter((e) => e.super_event === null);
    const [start, end] = [q.get("start"), q.get("end")];
    // As in its published code: without an end only what starts later, and a postponed one always
    if (start) all = all.filter((e) => e.start_time === null || (e.end_time !== null && ends(e.end_time) >= start) || dayOf(e.start_time) >= start);
    if (end) all = all.filter((e) => e.start_time === null || dayOf(e.start_time) <= end);
    if (q.get("super_event_type") === "none,umbrella") all = all.filter((e) => e.super_event_type !== "recurring");
    const [other, only] = [q.get("data_source!"), q.get("data_source")];
    if (only) all = all.filter((e) => e.data_source === only);
    if (other) all = all.filter((e) => e.data_source !== other);
    const keywords = q.get("keyword")?.split(",");
    if (keywords) all = city === "espoo" && !keywords.every((k) => KNOWN_IN_ESPOO.test(k)) ? [] : all.filter((e) => [...e.keywords, ...e.audience].some((k) => keywords.includes(idIn(k))));
    const words = city === "helsinki" && q.get("full_text")?.split(" or ");
    if (words) {
      // Finnish words in all their forms, more or less
      const stems = words.map((w) => w.slice(0, 5).replace(/set$/, "s"));
      all = all.filter((e) => stems.some((s) => JSON.stringify([e.name, e.short_description, e.description]).toLowerCase().includes(s)));
    }
    if (q.get("sort") === "start_time") all = all.toSorted((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? ""));
    if (q.get("sort") === "-start_time") all = all.toSorted((a, b) => (b.start_time ?? "").localeCompare(a.start_time ?? ""));
    const size = Math.min(Number(q.get("page_size") ?? 20), 100);
    const page = Number(q.get("page") ?? 1);
    if (page > 1 && (page - 1) * size >= all.length) return { ...json({ detail: "Invalid page." }), status: 404 };
    const next = page * size < all.length ? `${href}&page=${page + 1}` : null;
    return json({ meta: { count: all.length, next, previous: null }, data: all.slice((page - 1) * size, page * size) });
  }

  /** As if every point were the middle of all places */
  private near(q: URLSearchParams): Instead {
    const asked = q.get("service")!.split(",").map(Number);
    const all = this.units.filter((u) => u.distance <= Number(q.get("distance")) && u.services.some((s) => asked.includes(s))).toSorted((a, b) => a.distance - b.distance);
    return json({ count: all.length, next: null, previous: null, results: all.slice(0, Number(q.get("page_size"))).map((unit) => ({ ...unit, open: undefined })) });
  }
  /** One that it doesn't know is left out without a word */
  private hours(q: URLSearchParams): Instead {
    const known = this.units.filter((u) => u.open !== undefined && q.get("resource")!.split(",").includes(`tprek:${u.id}`));
    const results = known.map((u) => ({
      resource: { id: u.id + 1000, name: u.name, origins: [{ data_source: { id: "kirkanta" }, origin_id: "1" }, { data_source: { id: "tprek" }, origin_id: String(u.id) }] },
      opening_hours: u.open!.length ? [{ date: q.get("start_date"), times: u.open!.map(([start_time, end_time, resource_state]) => ({ name: "", start_time, end_time, end_time_on_next_day: false, resource_state, full_day: false })) }] : [],
    }));
    return json({ count: results.length, next: null, previous: null, results });
  }

  private venue(venue: Venue, url: URL): Instead | undefined {
    const all = this.posts[venue];
    const at = (p: RawPost) => `${url.origin}/posts/${p.slug}/`;
    const rss = { headers: { "Content-Type": "application/rss+xml; charset=UTF-8" } };
    switch (venue) {
      case "ham":
      case "amosrex": {
        if (url.pathname !== "/wp-json/wp/v2/events") return undefined;
        const size = Number(url.searchParams.get("per_page") ?? 10);
        const page = Number(url.searchParams.get("page") ?? 1);
        const pages = Math.max(1, Math.ceil(all.length / size));
        if (page > pages) return { ...json({ code: "rest_post_invalid_page_number" }), status: 400 };
        const shown = all.slice((page - 1) * size, page * size).map((p) => {
          const common = { id: p.id, modified: p.at, link: at(p), title: { rendered: p.title }, lang: "fi" };
          const [d] = p.dates ?? [];
          if (venue === "amosrex") return { ...common, content: { rendered: `\n<div class="slice"><h1>${p.title}</h1></div><p>${p.text}</p>` }, acf: { dates: (p.dates ?? []).map(({ day, from }) => ({ date: wordpress(day), time: from ? `${from}:00` : "" })) } };
          return {
            ...common,
            excerpt: { rendered: `<p>${p.text}</p>\n` },
            acf: { post_start_date: d ? wordpress(d.day) : null, post_end_date: d ? wordpress(d.lastDay ?? d.day) : null, post_start_time: d?.from ? `${d.from}:00` : "", post_end_time: d?.to ? `${d.to}:00` : "", schedule: d?.schedule?.map(([schedule_label, schedule_times]) => ({ schedule_label, schedule_times })) ?? null },
          };
        });
        return json(shown, { "X-WP-Total": String(all.length), "X-WP-TotalPages": String(pages) });
      }
      case "heureka": {
        if (url.pathname !== "/blogs/ajankohtaista.atom") return undefined;
        const entries = all.map((p) => `<entry><id>${at(p)}</id><published>${p.at}+02:00</published><updated>${p.at}+02:00</updated><link rel="alternate" type="text/html" href="${at(p)}"/><title>${p.title}</title><author><name>Joku Muu</name></author><summary type="html"><![CDATA[<p><meta charset="utf-8">${p.text}</p><p><a class="read-more" href="${at(p)}">Lisää</a></p>]]></summary></entry>`);
        return { headers: { "Content-Type": "application/atom+xml" }, body: `<?xml version="1.0"?><feed xml:lang="fi" xmlns="http://www.w3.org/2005/Atom"><title>Ajankohtaista</title><updated>2020-01-01T00:00:00Z</updated>${entries.join("\n")}</feed>` };
      }
      case "korkeasaari":
      case "ateneum":
      case "kiasma": {
        if (url.pathname !== "/feed/") return undefined;
        const ending = (p: RawPost) => (venue === "ateneum" ? `<p><a href="${at(p)}">${p.title}</a> / julkaistu sivustolla <a href="${url.origin}">Museo</a>.</p>` : `<p>The post <a href="${at(p)}">${p.title}</a> appeared first on <a href="${url.origin}">Museo</a>.</p>`);
        const items = all.map((p) => `<item>\n<title>${p.title}</title>\n<link>${at(p)}</link>\n<pubDate>${new Date(`${p.at}Z`).toUTCString().replace("GMT", "+0000")}</pubDate>\n<description><![CDATA[<p>${p.text}</p>\n${ending(p)}\n]]></description><content:encoded><![CDATA[<title>not this</title>]]></content:encoded></item>`);
        return { ...rss, body: `<?xml version="1.0"?><rss version="2.0"><channel><title>Museo</title><link>${url.origin}</link>${items.join("\n")}</channel></rss>` };
      }
    }
  }

  private families(): Instead {
    const row = (m: RawMuseum) => `<li><div class="kuva_txt_astia">\n<a href="/nayttelykalenteri/?nayttely_id=${m.id}">\n<div class="kuva cover" data-x-bg-src="/kuva.jpg"></div>\n\n<h3>${m.name}</h3>\n<p class="ingressi">${m.text}</p>\n<div class="teksti">\n<p class="paikka">${m.museum}</p>\n\n<p class="ajankohta">${m.days}</p>\n</div>\n</a>\n</div></li>`;
    const list = this.museums.map(row).join("\n");
    // Two lists, and some are in both
    return { headers: { "Content-Type": "text/html" }, body: `<!doctype html><html><head><title>Museot.fi</title></head><body><a href="/nayttelykalenteri/">Kaikki</a><h2>Vinkit</h2><ul>${this.museums.slice(0, 1).map(row).join("")}</ul><h2>Tapahtumia lapsiperheille</h2><ul>${list}</ul></body></html>` };
  }
}

const dayOf = (time: string): Day => (time.length === 10 ? time : dateOf(Date.parse(time)));
/** An end at midnight is the day before's */
const ends = (time: string): Day => (time.length === 10 ? time : dateOf(Date.parse(time) - 1));
