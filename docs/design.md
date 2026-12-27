# Design

## The server's instructions

Every assistant reads these when it connects. This bullet is in them, word for word:

> - Be proactive. These tools only read, so use them on your own initiative, without asking first. Tell the parent what fits their children without waiting to be asked. Offer a routine, such as ideas for the weekend every Thursday evening.

The Muse guide (`/muse.md`) says the same in its section "Be proactive", and its last step offers that routine.

Test (step 3), seen failing first: read the instructions through `client.getInstructions()` from a connected client, on Cloudflare's version and on the own computer's, and the guide from `/muse.md`. Both hold the bullet's three points, and neither has a rule against routines, schedules or use without a question.

## The tools

All five only read, and there won't be more: each one costs an assistant attention. An empty string or null counts as not given.

| Tool | Inputs |
| --- | --- |
| `kids_find` | `when`: today, tomorrow, weekend (default), next_week; or `from` and `to`, at most 31 days, within two years · `area`: Helsinki, Espoo, Vantaa, or a district of Helsinki; without it all three · `age`: 0–17 · `free_only` · `words` · `page` |
| `kids_event` | `id`, as `kids_find` gives it |
| `kids_venue_news` | `venue`: HAM, Amos Rex, Heureka, Korkeasaari, Ateneum, Kiasma; without it all · `days`: posts of the last so many days, 30 by default |
| `kids_hobbies` | `area`: Helsinki, Espoo, or a district of Helsinki · `age` · `words` · `free_only` · `starts_from`: only what begins on that day or later · `page` |
| `kids_places` | `area`: a district of any of the three cities, required · `kind`: playground, library, pool, rink, sledding_hill, youth_centre; without it the three nearest of each · `day`: whose opening hours, today by default |

- `weekend` is the coming Saturday and Sunday; on those days, what's left of it. `next_week` is Monday to Sunday. Days are Finland's.
- Kauniainen and every other town get "not covered", never an empty list.
- No address is taken, also not by `kids_places`: it would tell a service where a family lives.

### Order in `kids_find`

1. On these days, by time. One line for an event with several dates.
2. The regular sessions at Helsinki's playgrounds, apart: on weekdays they're more than half of everything and would hide the rest.
3. Running for longer, those that end first at the top. Also a show that's one entry for many weeks: "its days are on its page".

20 lines a page in all, at most 5 of them from the third part while there are others. What takes more than three days on end is in the third part. The first line says how many there are.

### What's matched and left out

- For children: by keyword (`espoo:a1` in Espoo, a set of ten in Helsinki). Otherwise by words in the name or short text, marked with `*`.
- `age`: out go events whose ages don't fit. Those without ages stay. 0–0, 0–99 and a highest age of 0 count as not given.
- `free_only`: only what the data calls free. A price of "0 €" for children alone isn't that, and the answer says so.
- Left out and counted: cancelled events, and Espoo's hobby courses. One that a source calls cancelled is left out of the others too, when it's surely the same: name, place, and all of its days, and no other time or ages.
- HAM's and Amos Rex's events have their dates as data, so those that match by words also come in `kids_find`. Posts of the other venues never do: the server doesn't read dates out of a text.
- Museot.fi's page for families is a source too, with days and without times. It has Taidehalli's workshops, so Taidehalli's own pages aren't read.
- The museums' sources don't say in which district they are. When one is given they aren't asked, and the answer says so.
- An event that two sources have is shown once, from the source that's first in `src/data/readers.ts`. It's one when the name, the town, the days and the ages are the same, the time is the same or the second one gives none, and the places can be the same: they share a word of their own ("Mallila" in "Mallilan kirkko"), and one isn't a library while the other is a church. In doubt both are shown.
- A day without a year (Cirko) gets it from the order of the page, and from the weekday if there's one. What stays unclear is left out and counted.
- With an area, events that don't say where they are are counted under "Left out".

### `kids_hobbies`

- A line is a season: name, place, price, ages, first and last day, and sign-up when the data has it. Those that haven't begun come first, then the running ones, then Espoo's.
- Helsinki has single days among its courses. They're counted apart, say "one day" and come last.
- Always said: whether there's room isn't known.
- Vantaa is refused with its own search's address, never an empty list.
- Espoo gives sessions. Two weeks of them are read, and those with the same name, place and ages are one line.

### `kids_places`

- What's sent is the fixed point of the district and the kinds of places, then the places' ids and the day. Never what the person wrote.
- Hours: those of the opening hours service; without them the place's own text, in quotes, and of a text with holidays or seasons only what's about the day. Lines after a season's heading go with it. When the text has dates that aren't understood as one day or one span, more of it is shown, "not clear for this day". Else "hours not given". On a public holiday, or the day before one, a sentence says that a place's own text can be about usual days.
- A rink's state only when it was written down in the last three days, with its day.
- Paddling pools only from June to August.

### When a city fails

Helsinki has copies of Espoo's events. When Espoo itself fails they stand in, and the answer says that they have no ages and that some may be missing. Espoo has 25 seconds to answer, so that there's time left for them.

An event that's free in the data while its text or another price names an amount is "free, but its text names a price".

## The sources

Each is a small reader behind one interface (`src/data/reader.ts`): given days, it gives events or says that it failed. A page whose shape has changed is a failure, never "nothing on". One is asked only when the question's place can match it. One that fails or is slow doesn't spoil the rest: it's named in a line that starts with "NOT ALL", before the list.

Helsinki is asked twice, by keyword and by words. Espoo is asked by keyword only, because it ignores a search by words.

## Example: `kids_find` with nothing given, on Friday 25 December 2026

What the tests' imitation of the services gives. Every event, place, price and id in it is invented.

```
For children, Saturday 26 – Sunday 27 December 2026, Helsinki, Espoo and Vantaa. Found 9 on these days, 1 regular session and 3 that run for longer.
No ages on a line: the data gives none. * found by words in its text, not by a children's keyword.

Saturday 26 December
- 10:00–15:00 Vesirata · Esimerkkihalli, Espoo · price not given · also Sun 27 · espooevents:pool1
- 12:00–16:00 Keppihevosajelua · Mallikirjasto, Helsinki · free · helsinki:sleigh
- 12:30–14:30 Lapsen kanssa -taidepaja: Linnat* · HAM, Helsinki · price not given · "Maalataan yhdessä. Osallistumismaksu 10 euroa." · https://www.hamhelsinki.fi/posts/lapsen-kanssa/ · ham:501
- 13:00–14:15 Lukukoira · Mallilan kirjasto, Vantaa · free · ages 7+ · helsinki:reading
- 15:00 Nukketeatteri: Keksitty kettu* · Teatteri Keksitty, Helsinki · 18 € · helsinki:show
- time not given Perhetapahtuma: Keksitty · Helsingin Taidehalli, Helsinki · price not given · "Työpaja koko perheelle..." · https://museot.fi/nayttelykalenteri/?nayttely_id=701 · museot:701
Sunday 27 December
- 10:30–11:00 Satutunti · Mallikirjasto, Helsinki · free · ages 3–6 · helsinki:story
- 11:30–13:30 Työpaja: koristeita · Museo Kuvitelma, Espoo · "Osallistuminen museon pääsylipulla. 6 € / 3 €." · espooevents:workshop
- 13:00 Let’s play!* · Amos Rex, Helsinki · price not given · "museo ja sisäpiha Koko perheen tapahtuma." · https://amosrex.fi/posts/leikki/ · amosrex:601

Regular sessions at Helsinki's playgrounds and Vantaa's parishes, 1 in all
- Sat 26 Dec 09:30–11:30 Perhekerho · Leikkipuisto Esimerkki, Helsinki · free · helsinki:play1

Running for longer, 3 of 3, those that end first at the top. The place's opening hours decide the days, and a show's days are on its page.
- until 31 Dec Lyhtyjen niitty · Museo Kuvitelma, Espoo · free · espooevents:lights
- until 6 Jan Otuspolku · Suomen Ilmailumuseo, Vantaa · price not given · "Polku." · https://museot.fi/nayttelykalenteri/?nayttely_id=703 · museot:703
- until 7 Jan Satukone · Teatteri Keksitty, Helsinki · free · helsinki:expo

Left out: 1 hobby course, 1 cancelled. Not covered: other towns, Facebook, Tiketti, cinemas, other parishes than Vantaa's and most places' own pages. kids_venue_news has news of museums, kids_places playgrounds and pools, kids_hobbies courses. Data: City of Helsinki, CC BY 4.0; City of Espoo, CC BY 4.0; Museot.fi, a museum calendar; own pages of HAM, Amos Rex, Sampo, Raatikko, Heureka, Merkki, Aviation Museum, Theatre Museum, Kapsäkki, Cirko, Hurjaruuth, Svenska Teatern, NetTicket, the church in Vantaa. Read 10:21.
```

## Example: `kids_event` with `espooevents:workshop`

Invented too.

```
Työpaja: koristeita
In English: Workshop: decorations
When: Sunday 27 December 2026, 11:30–13:30
Where: Museo Kuvitelma, Keksitynkatu 1, 00000 Espoo
Price: "Osallistuminen museon pääsylipulla. 6 € / 3 €."
Ages: not given
Sign-up: nothing about it in the data
About: "Tehdään koristeita pahvista & paperista. Tervetuloa!"
Link: https://museo.example/tyopaja
For children: marked "families with children" in the data. Organiser: "Museo Kuvitelma"
Data: City of Espoo, CC BY 4.0, read 10:21. Check the link before you go.
```

## Limits

| What | How much |
| --- | --- |
| An answer | about 5,000 characters, never over 8,000; the closing lines are kept when it's cut |
| Texts from a source | in quotes; a price 60 characters in the list, a description 1,500 |
| Pages read | 4 of 100 events for each search in a city; if there are more, the answer says that it isn't all |
| | 8 pages of 100 for Helsinki's courses; 2 of 50 for Sampo and Raatikko, 4 of 10 for the church in Vantaa |
| Waiting | 25 seconds for a page of a city, 20 for one event there, 10 for anything else. A question that has taken 35 seconds, also waiting for its turn, asks for nothing more, and after 45 it's answered with what there is. What was on its way then is kept for the next one. A source that didn't answer, or couldn't be asked in time, is named |
| At once | 6 requests for one question, as many as Cloudflare lets wait at the same time |
| Requests | 60 an hour to each city, the Service Map and the opening hours; 24 to HAM, Amos Rex, Sampo and Raatikko, 30 to the church in Vantaa, 12 to every other. The public server has the same for everybody together: [what a busy hour asks](sources.md#what-a-busy-hour-asks) |

Cities are asked at the same time, one city's pages one after another. Nothing is asked again by itself.

## What's kept

| What | How long |
| --- | --- |
| A city's events for the days asked, only the fields that are shown | 1 hour |
| All other places' events and news, Museot.fi | 6 hours |
| Helsinki's courses | 12 hours |
| Places near a district, and their hours | 1 hour |
| A failure, and an answer that lacks something because of one | 10 minutes, so that asking for all its pages again each time fits into the hour's requests. After an error or an answer that isn't understood it's about what was asked, and about the whole service, for 2 to 10 minutes, when a second question fails soon after, or when nothing came back: 2 for the cities, 4 to 5 for places with several pages, 10 for the others. One event by its id never closes a service with an error: anybody can make up an id |

Kept in the server's storage: memory is nearly always empty when one person uses it. No question, age or area is kept, and none of them is sent to a source: only the days are, and for `kids_places` the district's point. There's no schedule: the server asks when an assistant does.

An answer says when its data was read. The public server says how old it can be at most instead (`atMost` in `src/public/own.ts`), because a time would tell that somebody else had asked for the same.
