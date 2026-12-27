# Instructions for agents

An MCP server that tells parents what's on for children in Helsinki, Espoo and Vantaa. It runs on the person's own computer, or in their own Cloudflare account, with the same tools and answers. It only reads. Keep it small. Ask the maintainer before changing a rule.

## Never

- Say more than the data does: no price, age or time that isn't given, no "event" made out of a news post, no date read out of running text.
- Let an empty list stand for a failure. A source that failed, changed its shape or was cut short is named in the answer. Another town than the three is refused.
- Send anything about the question to a source except the days, or write it down: no age, district or word, and an event is kept under a hash of its id, because anything can be given as one. The one exception is `kids_places`: it sends the fixed point of the district (`src/points.ts`) and the kind of place. No address is ever asked for, taken or sent. No log.
- Contact a real service from a test. While developing, fetch a page once, keep it outside the project and work from that. No real event or text goes into this repository.
- Pass for a browser, run a page's script, or ask more often than `src/data/gate.ts` lets.
- Open any other page of ateneum.fi or kiasma.fi than their feeds: their robots.txt closes the sites.
- Forbid an assistant to use the tools by itself, in a routine or in a summary. They're told to be proactive. The server itself has no schedule and no background work.
- Tell anyone to run `npx fi-kids-activities-mcp-app`: the name on npm isn't ours.

## How it's built

Shared by both versions:

- `src/data/reader.ts`: what every source of events is to the rest. `readers.ts`: all of them, in the order in which one wins when two have the same event.
- `src/data/cities.ts`: Linked Events of Helsinki and Espoo. `events.ts`: how one entry is read: times, ages, prices, what's for children.
- `src/data/page.ts`: what the readers of a place's own page share. `heureka.ts`, `calendars.ts` (Sampo, Raatikko), `stages.ts`, `museums.ts`, `parish.ts`: those readers.
- `src/data/courses.ts`: Helsinki's courses, for `src/hobbies.ts`. `src/data/nearby.ts`: the Service Map and the opening hours, for `src/places.ts`.
- `src/data/venues.ts`: news feeds, and the events of HAM and Amos Rex. `museot.ts`: Museot.fi's page for families, with the table of museums in the three cities.
- `src/data/gate.ts`: the only way to a service: limits, how long a question may take, what rests after a failure, what's kept and for how long. `send.ts` sends.
- `src/when.ts`: days and times in Finland. `src/areas.ts`: cities and districts. `src/text.ts`: others' texts made safe.
- `src/answers.ts`: what the tools find and say. `src/say.ts`: what they say in the same way. `src/server.ts`: the tools and the instructions for assistants.
- `src/kept.ts`: what's remembered: values by name, each until its time, in SQLite. Synchronous, so nothing comes between reading and writing.

On a computer, `src/local`: `index.ts` is the command, one process for each assistant. They share a folder (`files.ts`), and one lock for each service lets one at a time ask it.

On Cloudflare, `src/worker`:

- `index.ts`: OAuth, limits, and which page. It passes an assistant's request on to one Durable Object, `object.ts`, which does everything else.
- `relay.ts`: where requests for the events leave from: the Worker's `fetch` handler, which `placement` runs in Finland. It doesn't apply to Durable Objects, so the object decides what's asked and when, has the handler send it, and reads the answer itself: the handler has little computing time. Every call that may ask a service goes through `visit()`. The free plan's 50 requests are counted for that handler, so for one call of an assistant. What was on its way when the handler was lost is asked for once more, which counts against the limit. An assistant that hangs up doesn't end the handler before that's there. It's not a way around a refusal: a 403 or 429 counts as soon as it begins (`read()` in `send.ts`).
- `vault.ts`: wrong PINs and disconnected assistants. `keys.ts`: sealing and signing.
- `words.ts`: every text on the pages, in English and Finnish.
- `wrangler.jsonc`: people's copies get resource ids written into it. Never rename a binding, the class or the objects "owner" and "keyring", and only add migrations.
- `docs/update-fi-kids-activities-mcp-app.yml` is the update workflow for people's copies, which don't get `.github/`. The one in `.github/workflows` is the same file. A copy's workflow can't update itself, so its logic is in `scripts/merge-wrangler.mjs`.
- No script named `build`: Cloudflare would run it before each deploy.
- `durable.ts` and `address.ts`: the little that both Workers need.

For everybody, `src/public`: a second Worker, without a sign-in and with the same tools and sources. Nobody's own copy has or needs it.

- It's a Worker, a class and an object of its own (`wrangler.public.jsonc`, with how to deploy it), and never a setting of a person's own server: one mistake would open that. `test/worker/public/apart.test.ts` keeps them apart. The domain and the list that it's in stay out of this repository.
- `public.json` (and `public.schema.json`) says what it is, in English and Finnish. The page, the server card and whoever lists the server take their texts from there.
- `own.ts` has all that's only this project's: the limits' numbers, the sources, the page's sentence on what's kept (`KEPT`), and how an answer says how old it is (`atMost`): never when it was read, but for what everybody gets alike. The other files, and their tests but `kids.test.ts`, name no source, tool or town, so that another project can take them unchanged. Keep it so.
- `index.ts` refuses what isn't JSON, and a list of several questions, before the object hears of it: one question alone can need 47 of the 50 requests that Cloudflare allows for a request (`test/find.test.ts`).
- `limits.ts`: requests of a minute from one address, and of an hour from all, only in memory. One address gets half of what the others have left of the hour (`untilShare`). The minute's number is set by the computing time of the dearest question: measure it again when a tool gets dearer. `sharing.ts`: the same share of a source's hour. That's in the storage, because Cloudflare ends an idle object after some seconds, but by one of 64 groups. A source with `alike: true` has none: one reading of it serves everybody. Never write an address to the storage, also not hashed, nor a row for a request: the free plan counts them.
- What's missing in an answer only because its asker has used up its share isn't kept for the others (`keep` in `gate.ts`).
- `caller.ts` alone decides who's counted: an address, or the first 48 bits of an IPv6 one.
- What `noted` in `pages.ts` and `SECURITY.md` say about who's remembered, and for how long, must stay exactly true. Nothing in the storage is encrypted there, so a name or a value never holds a word, an age or a district that somebody typed.
- How much a busy hour asks of the sources: `docs/sources.md`.

## Adding a source of events

1. Write in `docs/sources.md` what was seen: address, size, fields, what its robots.txt and terms say.
2. Imitate it in `test/emulator`, with invented events in the shape that was seen, and write the test first.
3. `src/data/<name>.ts`: a function that takes the gate and makes a `Reader`. Its events have ids `<name>:…`, their days, and only what the source says. Ask through `gate.ask`, keep through `gate.keep`. A page without any event it can read is `gate.failed(…)`, and one that's only about an event by its id has `one: true` too, so that a made-up id closes nothing. Entries that can't be read are counted in `missing`.
4. One line in `src/data/readers.ts`, and one in `SERVICES` there, so that a reset waits for it. `alike: true` when the whole list is read whatever is asked.
5. Dates come only from what the page marks as a date: a field, JSON-LD, a date element.
6. An entry in `sources` in `public.json`, with the licence that was found. A source whose terms forbid passing it on isn't for the public server: ask the maintainer.

The rest follows by itself: areas, ages, one line for each event, the same event from two sources once, and a failure in one line.

## Work

- `npm run check`, `npm run lint`, `npm test`, `npm run build:local`, `npm run build:check` (both Workers' bundles and their size). `npx playwright install chromium` once.
- `PAGES_OUT=file` saves the pages that the tests see.
- Five tools at most.
- Whatever a tool says must be the same in both versions: `test/worker/assistants.test.ts` asks both.
- Answers are short: about 5,000 characters, never over 8,000. What's missing comes first, what isn't covered last, and both stay when an answer is cut.
- Tests stay on this computer (`test/support/offline.mjs` for Node.js, `--host-resolver-rules` for the browser), and wait for a result, not for a time.
- Each rule has a test that fails without it.
- Pages: one question, few words, English and Finnish, WCAG 2.2 AA.
- A pressed button says that its answer is on its way (`BUSY_SCRIPT` in `src/worker/html.ts`, on every page with a form). Every form must work without the script.
- `server.json` is the entry in the official MCP registry. The job `registry` in the release workflow sends it at each release (GitHub's sign-in, no token). It leads only to the README, and an entry can't be erased.
- Exact versions in package.json, the newest MCP SDK, few packages.
- Comments only for a why that isn't obvious. Conventional commits: release-please makes the releases from them. A change to only the public server is `fix(public)` or `feat(public)`, so that it's released and whoever runs one can deploy it. People's own copies then get an update that changes nothing for them. `chore`, `refactor`, `test` and `docs` make no release.
