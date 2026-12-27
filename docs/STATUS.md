# Status

What's known on 27 December 2026. The facts about each source are in [sources.md](sources.md), the rules in [design.md](design.md).

## Works

Both versions, in tests against an imitation of every service: the five tools, sign-in, settings, updates, restarts, and services that fail, are slow or give something else than was asked.

The public server (`src/public`) too, in the same kind of tests: the same tools and answers without a sign-in, but for the time at which something was read, its limits, its page and its server card. It has never been deployed.

## Seen on the real services

The finished local server, on 25 December 2026, with at most 2 requests to each:

- **The coming weekend:** 3 seconds, with all 17 sources. All were understood. Sampo, Raatikko and the church in Vantaa had nothing on these two days, which was right for the theatres (their first shows are in January and February).
- **13–17 January in Vantaa:** 10 clubs of the parishes.
- **Hobbies:** the first of 8 pages from Helsinki and of 2 from Espoo. All 8 pages in a row haven't been read from the real service: that should take 15 to 35 seconds.
- **Places near Kallio and Tapiola:** half a second each, with the hours of 26 and 28 December.

## Measured against Cloudflare's free plan

The answers that the services gave, saved, put through the finished Worker on a fast Mac (workerd, from Cloudflare). Cloudflare's processors can take longer.

| What | Requests | Time on the processor | Answer |
| --- | --- | --- | --- |
| `kids_find` for 31 days, all three cities, nothing kept, 4 full pages from every search: 13 MB | 29 | 0.38 s | 4,900 characters |
| The same again within the hour | 0 | 0.05 s | |
| `kids_hobbies` for both cities, nothing kept: 12 full pages, 10 MB | 12 | 0.22 s | 4,500 characters |
| `kids_places` | 2 | 0.02 s | 3,000 characters |
| `kids_venue_news` for all | 4, at most 12 with nothing kept | 0.03 s | 4,800 characters |

| Limit of the free plan | Ours at most |
| --- | --- |
| 50 requests outward for each request, counted for the Worker's handler, which sends them ([Workers](https://developers.cloudflare.com/workers/platform/limits/)) | 29 measured. 47 at worst: every list needs all of its pages, the search by keyword gives nothing, and Espoo fails, so that Helsinki's copies are read. A test counts them (`test/find.test.ts`), and it fails when a new source adds one. A weekend: 20 |
| 6 connections that wait at the same time (same page) | 6 |
| 30 seconds on the processor for a request in a Durable Object ([Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/)) | 0.4 s |
| 10 ms on the processor for a request in the Worker before it (Workers) | It checks the token, passes the request on, and sends the 29 requests without reading their answers: less than 1 ms for those with 13 MB in all, measured with a small Worker built the same way. Reading them there took about 30 ms, so the object does |
| 128 MB of memory (Workers) | about 25 MB in use, more until it's cleaned up |
| 8 MB for one value in the storage (Durable Objects) | under 4 MB with 800 events of the longest texts, in a test. One that didn't fit would be answered and not kept |
| 100,000 requests a day, 13,000 GB-s a day ([prices](https://developers.cloudflare.com/durable-objects/platform/pricing/)) | A question that waits 45 seconds, the longest there is, is 6 GB-s |

The public server, measured in the same way on 27 December 2026, with 1,700 events of a month kept in all three cities:

| What | Ours |
| --- | --- |
| The dearest question, a month in all cities, with everything kept | 25 ms on the processor. The first one, which reads it all: 0.1 s for these small ones, 0.4 s for the real answers above |
| Any other question, and the smallest request | 1 to 7 ms, and under 1 ms |
| Requests of an assistant that connects and asks one question | 3, or 4 with the older protocol |
| Requests a day at most, of the account's 100,000 | 36,000: 1,500 an hour |
| Rows written for each request to a source. The free plan has 100,000 a day for the account | 4, so 49,000 a day if every source were asked as often as its limit lets it. A question whose events are kept writes none |
| GB-s of an object that's awake all day, of the account's 13,000 | 11,000 if it's never quiet for a whole day. Several servers in one account share the 13,000, as they do the requests and the rows |

Cloudflare's pages were read on 25 December 2026. So all sources fit, and none was left out for it. The least room is in the 50 requests: 3 are left, so a new source of events should cost one, and after three of them another source has to read fewer pages.

## Guessed

- That Cloudflare's free plan is enough on a busy day.
- That Museot.fi shows only the next day of an event that's repeated.
- That the table of museums has all in the region that ever have something for families.
- That HAM's and Amos Rex's lists go on taking 100 and 50 a page.
- That few of Espoo's events for children lack a keyword for them. Those that do are missing, and nothing tells.
- That Cirko's list goes on in order of time, and drops a show at most 60 days after its last day: its dates have no year. When no year fits, its shows are left out and counted.
- That the words for "nothing found" on the parishes' page stay as they are. Other words would be told as a failure, not as an empty day.
- That Vantaa's places are in the opening hours service like Espoo's. If not, their own texts are shown.

## Gaps

- Museums' and theatres' events have no district, so a question about one leaves them out, and says so.
- Espoo's hobbies for young people only, and those that begin more than two weeks ahead.
- Sledding hills: the Service Map has only six.

## Later

- **When there's something:** Linnanmäki in spring, the National Museum from April, the Museum of Technology in January.
- **Maybe:** the Opera, the National Theatre, Musiikkitalo, churches in Helsinki and Espoo, Flamingo, Haltia, Artsi, other regions with Linked Events, libraries of the whole country.

## Left out

- **Vantaa's calendar and hobby search:** no interface that's published.
- **Tampere, Turku and Oulu:** other towns, and Oulu's calendar needs a key by contract.
- **Addresses:** a search near one would send it.
- **Facebook, Ticketmaster:** closed to programs, or only with a key.
- **Tiketti, Lippu.fi, Finnkino, Morning Bell:** no public interface, or they turn programs away.
