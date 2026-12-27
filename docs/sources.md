# The sources

What was found out on 25 December 2026, with 62 requests, one at a time. Each fact is **seen** (in an answer), **read** (in the service's published code or pages) or **guessed**. The published code is [City-of-Helsinki/linkedevents](https://github.com/City-of-Helsinki/linkedevents) at 4f98a87; what runs at the cities can differ.

## Linked Events of Helsinki and Espoo

`https://api.hel.fi/linkedevents/v1/event/` and `https://api.espoo.fi/events/v1/event/`. No key (seen).
Licence CC BY 4.0: Helsinki unless otherwise stated (read in its code), Espoo on [Helsinki Region Infoshare](https://hri.fi/data/dataset/espoon-tapahtumarajapinta) (read as a search result's summary). Some pictures have a narrower licence, so we show none.

### What works

| Parameter | Helsinki | Espoo |
| --- | --- | --- |
| `start`, `end` as `2026-12-26`: the whole days, Finnish time, everything that overlaps them | seen | seen |
| `super_event_type=none,umbrella`: single events and the dates of a series, without the series itself | seen | seen |
| `include=location`, `include=location,keywords` | seen | seen |
| `keyword=a,b` (any of them; also matches the audience field) | seen | seen, but **one unknown id gives 0 events and no error** |
| `full_text=lapset or perhe`, `full_text_language=fi` | seen | **ignored without an error**: all 523 events came |
| `data_source!=espoo_le` | seen | not needed |
| `division=kunta:vantaa` | seen | not tried |
| `min_duration=1d`, `max_duration=1d` | seen | seen, 14 and 36 seconds |
| `event_status=EventCancelled` | seen | not tried |
| `super_event=<id>`: the dates of a series | not tried | seen |
| `sort=start_time`, `-start_time`; `page`; `page_size` up to 100 | seen | seen |
| `bbox`, `dwithin`, `is_free`, `suitable_for` | read | not tried |
| Asking for fewer fields | there's no such parameter (read) | same |

A parameter that a server doesn't know is ignored in silence, so an answer has to be checked against what was asked.
`suitable_for` drops every event without ages (read). So ages are compared here, not there.

### Size and time

| Asked | Events | Size | Time |
| --- | --- | --- | --- |
| Helsinki, 3 days, `yso:p4354`, series too, with places and keywords | 100 of 108 | 1,236 kB | 7.6 s |
| The same without places and keywords | 100 of 108 | 588 kB | 3.4 s |
| The same days, no series, no Espoo copies, with places | 26 | 239 kB | 2.4 s |
| Helsinki, a week in January, ten or so children's keywords, with places | 100 of 200 | 714 kB | 2.8 s |
| The same week by words | 100 of 230 | 729 kB | 3.4 s |
| Espoo, the same week, `espoo:a1,yso:p4354`, 50 a page | 50 of 106 | 411 kB | 3.9 s |

No compression was used in the answers, though it was offered. `JSON.parse` took 1–2 ms for each of these on a Mac; on Cloudflare it wasn't measured. A place is about half of each event.

### Series, times, state

- A series is an event of type `recurring` that lasts from its first to its last date (August to May), and each date is an event of its own with `super_event`. Asked for a weekend, 82 of 108 were series or Espoo's copies, and a series comes even when none of its dates is in the weekend (seen). Hence `super_event_type=none,umbrella`.
- Times are UTC with a `Z`. An event without a time has only a date: `2026-12-10` (seen); its end date is its last day (read). An end at midnight Finnish time means the day before (guessed from exhibitions that end at `22:00Z`).
- `end_time` can be missing: all 36 of Lippupiste's have none (seen).
- A show with many performances can be one event from 9 December to 24 January, with its days only in the text or on its page (seen).
- `EventRescheduled` says nothing: it's on all of Lippupiste's and nearly all of the culture centres' events. The import program sets it whenever something changed (read). It isn't shown.
- Cancelled events stay in the list as `EventCancelled`, often with PERUTTU in the name (seen: 21 from 1 December on, series included).
- Ids are a program's name, a colon, and small letters, digits and hyphens: `helsinki:` with ten of them, `jiiri:` with a UUID, `hkm:wp-1385`, `hko:2-4522` (seen on 27 December 2026: 400 of them, with four requests). Anything else isn't asked for.
- Ages: 0–0, 0–99 and a highest age of 0 are used for "no limit" (seen). Real ages are rare in Helsinki: 15 of 100 in the January week.
- Prices are free text for people: "15 €", "0-12€", "15", a sentence, or a web address (seen). One event can have four. `is_free: false` with no price is common. `is_free: true` can mean the entrance only: a free day named the price of one part in its text (seen).
- A name can be missing in Finnish (seen: Swedish only, English only).

### What is for children

- **Helsinki:** `yso:p4354` (children) isn't enough. Many use `yso:p13050` (families with children), `yso:p4363` (families), `yso:p16485` (pupils), `yso:p20513`, `yso:p15937`, `yso:p27455` (babies, toddlers) or `yso:p8105` (playgrounds), and some none at all: one that was meant for pupils had only a keyword for sports. For a weekend, words found 53, among them all 26 of `yso:p4354`, but also a peer group for carers. So a match by words has to be checked in the name and the short text.
- **Espoo:** the audience `espoo:a1` (families with children) is the one that's used. For 26 December to 3 January `yso:p4354` was on 1 of the first 100 events.
- **Playgrounds:** 60 of 100 events in Helsinki's January week are at a playground (Leikkipuisto …), mostly weekly mornings for small children.
- **Espoo's hobby courses** (`hobby_categories` isn't empty) are in the same list: 44 of the first 100 for the holiday week, such as music lessons from August to May.
- **Vantaa** is in Helsinki's data, mostly libraries: 100 events from 26 December to 31 January, 19 of them with `yso:p4354`. The museums and children's culture centres weren't seen there.
- **Lippupiste** is only Helsinki City Theatre and Studio Pasila: 36 performances of 7 shows in a month, none with a children's keyword or a price (seen). The keywords in its import program include children's play, family event and circus (read). "A large share of paid events", as we first thought, is wrong.

### The same event twice

- Helsinki holds a copy of Espoo's events (`espoo_le:`) under other ids, **without their ages and languages**. We leave the copies out and ask Espoo itself. When Espoo fails, the copies can stand in.
- A venue can also enter its event in both cities, or twice in one: same place id, start and name, other id (Museo Leikki; Hakasalmen huvila). Those three together find them.

### Districts

A place in Helsinki names its district and part (Kallio, Linjat). In Espoo and Vantaa only the city. Espoo's events name areas by keyword (`espoo:p54` Tapiola), some of them dozens at once.

## Museums and other places

robots.txt first, then at most 5 requests to each.

| Venue | Anyone may read? | What there is |
| --- | --- | --- |
| **HAM** | yes: nothing is closed in robots.txt; its terms say nothing on reuse | WordPress events, `/wp-json/wp/v2/events`, with date and time in fields (`acf`). `lang=fi` and `_fields` work: 50 events are 45 kB. 133 in all, newest entry first. Workshops for a child together with an adult are there and weren't seen in Linked Events |
| **Amos Rex** | yes; no terms found on its front page | The same kind of address, dates in `acf.dates`. 66 in all; 50 with their text are 454 kB, and one request in six hours, so the text is always asked: it's what tells whether an event is for children |
| **Heureka** | yes: robots.txt closes shop pages, not the blog | `/blogs/ajankohtaista.atom`, 9 kB: 6 posts with date, link and short text. Its Christmas holiday and winter camps are there |
| **Korkeasaari** | yes | `/feed/`, 368 kB: 10 news posts, mostly about animals. Its events page isn't in the feed. The WordPress interface is closed (404) |
| **Taidehalli** | yes | `/feed/` has only press posts, and the WordPress interface doesn't list the news. The sitemap that robots.txt names does: `taidehalli_news-sitemap.xml`, 149 kB (19 kB packed), 502 addresses in three languages since 2019, each with the time of its last change. The Finnish ones are under `/news/`. A post's page (184 kB, 39 kB packed) has its title in `og:title` and its text in `news_single_description`; `og:description` is only "Taidehalli". Two pages were read: the family workshop of 26–27 December is there, with its times in the text. **Not used:** Museot.fi has these workshops with their day |
| **Ateneum, Kiasma** | the feed | robots.txt closes everything to programs that it doesn't name. The feed is published for programs, and it's read only when an assistant asks for it; no other page of the two sites is. `/feed/`, 11 and 12 kB, 10 posts each with title, link, date and a short text that ends with "/ julkaistu sivustolla …" or "The post … appeared first on …". A few posts a month: programme overviews, exhibitions, projects. **No single family workshops**: those are on https://ateneum.fi and https://kiasma.fi. Some exhibitions and shows are in Linked Events too: 3 and 5 from 25 December to 31 January |
| **Annantalo** | yes | not needed: its events are in Linked Events (`kulke:` and `jiiri:`) |

HAM's `schedule` gives an entry that lasts for weeks its days, as labels such as `20.1.2027` with the times as text; for others the labels are languages (seen). Of Amos Rex's 50 entries one had a word for children in its title and five more only in their text.

Texts of venues aren't under an open licence. We show the name, days and times, place, price and ages, a link, and at most 300 characters of the text.

## Museot.fi

`https://museot.fi/lapsiperheille.php`, "Tapahtumia lapsiperheille": children's events at museums in the whole country, on one page of 413 kB (seen, one request). Its robots.txt is empty (seen). It publishes no licence that we found.

- Each event is a link with `nayttely_id=` around `h3` (name), `p.ingressi` (short text), `p.paikka` (museum) and `p.ajankohta` ("27.12.2026 - 10.1.2027"). All 64 had both days (seen). 18 were on the page twice.
- No town and no time of day (seen). So `src/data/museot.ts` has a table of the museums in Helsinki, Espoo and Vantaa. It's made by hand from the page and from what we know of the region's museums: one that's missing there isn't shown, and nothing tells.
- An event that's repeated shows one day, probably the next one (guessed).
- Two of the 64 were offers in a shop, "-20 %". They're left out.
- HAM and Amos Rex are left out here: their own sites have the times.

## Heureka, theatres, small museums, the parishes in Vantaa, NetTicket

Seen on 25 December 2026, two or three requests each, and once more through the finished program. None of them closes in robots.txt what's read. None has an open licence that we found, so only a title, dates, a link and a short text are shown.

| Source | Address | What's read | Size |
| --- | --- | --- | --- |
| **Heureka**, the day's programme | `www.heureka.fi/pages/tapahtumakalenteri?section_id=…` | A script block with each show's first and last day, times by weekday, exceptions and closed days. It's read by pattern and never run. The section's name changes with the site's look: then the whole page is read instead | 113 kB, the whole page 1.6 MB |
| **Sampo**, **Raatikko** | `/wp-json/tribe/events/v1/events?per_page=50&start_date=…&end_date=…` | Every performance, with times and price. No event gives an empty list (Sampo and Raatikko for 26–27 December). Raatikko's titles repeat the date, which is cut off. `AikuistenSampo` is for adults | 103 and 211 kB for two or three months |
| **The church in Vantaa** | `kirkkovantaalla.fi/tapahtumahaku/?filter_pwd_events_target_group[]=1750&filter_start_date=…&filter_end_date=…` | Clubs and family church, times in `<time datetime>`, 10 a page. A weekend without any was a page that says so | 218 kB a page |
| **Kapsäkki** | `kapsakki.fi/ohjelmisto-liput/` | Those labelled `Lastenesitys`, with their days. Their times are on each show's page, which `kids_event` reads | 106 kB, a show 82 kB |
| **Cirko** | `cirko.fi/ohjelmisto/` | The family series `CirkOtus`: day and time without a year, in the order of the shows' first days, so the year follows from the order | 72 kB |
| **Merkki** | `merkkiin.fi/tapahtumat/` | Workshops with day and time (`span.event-date`) | 75 kB |
| **Aviation Museum** | `ilmailumuseo.fi/tulevat-tapahtumat/` | JSON-LD, badly formed | 140 kB |
| **Theatre Museum** | `teatterimuseo.fi/ajankohtaista/tapahtumat/` | Days without times | 60 kB |
| **Hurjaruuth**, **Svenska Teatern** | `hurjaruuth.fi/ohjelmisto/`, `svenskateatern.fi/repertoar/` | First and last day of each show, no times. Svenska Teatern's children's shows are known only by their text | 173 and 87 kB |
| **NetTicket**, for children | `www.netticket.fi/lapset` | Shows with price and day. It names no town, so only those of Teatteri Vantaa are kept. Its robots.txt closes the partner feeds, not this page | 50 kB |

## Hobbies

- **Helsinki:** the same service with `event_type=Course`. Without it no course is given, and nothing tells (seen). With `keyword=yso:p4354&super_event=none&sort=-start_time`, 60 days: 767 courses, 100 a page, 726 kB and 2 to 4 seconds each (seen). One entry is a season, but not always: 22 of 765 last a single day, such as workshops and days at a farm (seen, 25 December 2026). Ages are often real; the city's swimming schools have them only in the name, "5–6-vuotiaat". `registration` was empty in all, so nothing says whether there's room. A sign-up date can be a year old (seen).
- **Espoo:** among its events, those whose `hobby_categories` isn't empty. Each is a single session or a season. No filter for them was found. Those only for young people (`espoo:a3`) aren't asked for.
- **Vantaa:** `harrastukset.vantaa.fi` has no interface that's published.

## Service Map

`https://api.hel.fi/servicemap/v2/unit/`, no key, CC BY 4.0 (read as a search result's summary; hri.fi answered 403).

- `service=475,813&lat=…&lon=…&distance=5000&page_size=100`: the nearest first, with `distance` in metres (seen). 60 to 95 places for a district, 0.4 s.
- Kinds: 475 playground with staff, 389 without, 813 library, 729 swimming hall, 426 outdoor pool, 238 paddling pool, 406 outdoor rink, 1083 sledding hill (6 in the three cities), 468 youth centre.
- Opening hours: `connections` with `section_type` `OPENING_HOURS`, a text with a line for each weekday and holiday. Holidays are "26.12.2026" in Finnish and "Dec. 26, 2026" in English (seen).
- `observations` say in which state a rink is. They can be years old: one was from 2022 (seen). Only those of the last three days are shown, with their day.
- **Districts:** a search by a district's name gave an error. So `src/points.ts` has a point for each: the centres (`centroid`) of `administrative_division/?municipality=…&include=centroid&type=district,sub_district,neighborhood`, read on 25 December 2026 and rounded to about 100 metres. A district with parts has the middle one of theirs, because the centre of one by the sea can be in the water. Islands and sea areas are left out. Four of Helsinki's names in events aren't there, and have the point of the closest one that is.

## Opening hours by day

`https://hauki.api.hel.fi/v1/opening_hours/?resource=tprek:8215,…&start_date=…&end_date=…`, Helsinki's service. No licence was found.

- The id after `tprek:` is the Service Map's. One that it doesn't know is left out without a word, and `opening_hours` can be empty (seen): then the place's own text is shown, in quotes.
- Espoo's libraries, playgrounds with staff and swimming halls were there too (seen for Tapiola). Vantaa wasn't tried.
- `resource_state` is `open`, `closed` or `self_service` (seen). Any other is shown as it's written.

## Licences

Looked for on 27 December 2026, on each front page and on the pages with terms that it links to, because the public server (`src/public`) passes on what it reads to anyone. **None forbids that.** What `public.json` says about each source comes from here.

| Source | Licence | What was seen |
| --- | --- | --- |
| Helsinki's and Espoo's event services, the Service Map | CC BY 4.0 | On Helsinki Region Infoshare, for [Helsinki](https://hri.fi/data/dataset/linked-events-tapahtumarajapinta), [Espoo](https://hri.fi/data/dataset/espoon-tapahtumarajapinta) and the [Service Map](https://hri.fi/data/dataset/helsingin-kaupungin-palvelurekisterin-rest-rajapinta) (read as a search result's summary) |
| Opening hours (Hauki) | none found | Only its code has one, MIT |
| Ateneum, Kiasma | none found | Their robots.txt closes the sites to programs that it doesn't name. The museums' open data is about their collections, not their news |
| HAM | none found | Its page with terms is about cookies and liability |
| Museot.fi, NetTicket | none found | Their terms are for the Museum Card, and for buying tickets |
| Raatikko | none found | "Kaikki oikeudet pidätetään": all rights are reserved |
| Amos Rex, Cirko, Aviation Museum, Kapsäkki | none found | A copyright line only |
| Heureka, Korkeasaari, Merkki, Sampo, Hurjaruuth, Svenska Teatern, Theatre Museum, the church in Vantaa | none found | Nothing about it |

## What a busy hour asks

The limits in `src/data/gate.ts` were set for one family. The public server has the same ones for everybody, because what one person asked for is there for the next one, for an hour or longer.

- **One list for everybody:** the museums, Heureka, Cirko, Hurjaruuth, Svenska Teatern, NetTicket and all the news are usually read once in 6 hours, however many ask, and when something of one fails, at most 6 times an hour.
- **By days:** a city's events are read once an hour for each choice of days. Most people ask for today, tomorrow, the weekend or next week. Sampo, Raatikko and the parishes have the same choices, for 6 hours.
- **By event or district:** each event that somebody opens is one request to its city, and each district two, to the Service Map and the opening hours.

So Helsinki's 60 requests an hour are used up first. An imitated hour on 27 December 2026, with as many events a day as were seen on 25 December, and habits that are a guess: nine of ten families choose the weekend (half of them), today, tomorrow or next week, one of ten its own days. Six of ten then open an event, a quarter asks about a district, and one in seven about hobbies.

| Families in the hour | Their answers with nothing missing | Events that opened | The same when all come from one address |
| --- | --- | --- | --- |
| 40 | all | all | 35 of 40, and 15 of 22 events |
| 80 | 76 | 35 of 37 | 72, and 21 of 37 |
| 160 | 147 | 61 of 74 | 143, and 31 of 74 |

- When three of ten choose their own days, 160 families get 127 answers with nothing missing, and 83 from one address.
- The other answers name what's missing and say when to ask again. Some assistants' companies send everybody's requests from few addresses, so they meet this first. Helsinki's courses are 8 requests at once, which one address can seldom get after others have asked from it.
- The limits stay as they are until one is seen to be full. The next step then is a higher one for Helsinki's events in the public server: 120 an hour would be one request in 30 seconds.
