# Security

What this program protects, and what it can't, on [your own computer](#on-your-own-computer) and [on Cloudflare](#on-cloudflare), and what's different on [a public server](#the-public-server).

## Reporting a problem

Use **Report a vulnerability** on this repository's *Security* tab, not a public issue. Say what you found, how to repeat it, and the version. Never include a PIN.

Problems at Cloudflare, GitHub, an assistant, a city's service or a museum's site belong with them.

## What you ask about

Your children's ages and where you are say something about your family. So:

- **Nothing of it is written down,** and there's no log and no telemetry. An age, a district and words are used in memory to answer, and are gone after that.
- **No request for events or hobbies has them.** The cities are asked for all children's events on the days you want, and the rest is chosen here. For one event, its own id is asked for.
- **For places near you, a point in the middle of the district is sent,** the same one for everybody who asks about it. An address is never asked for or sent: one that's given is refused.
- **Your assistant keeps what it was told**, in its chat history and by its company's rules. This program has no say in that.

## Who learns what

| Who | When | What |
| --- | --- | --- |
| Helsinki's and Espoo's event services (`api.hel.fi`, `api.espoo.fi`) | An assistant looks for things to do, or for all about one event | For which days, or which event |
| Museums, theatres, a circus, Heureka, NetTicket and Museot.fi ([the list](README.md#where-the-events-come-from)) | The same, when what's asked can be in Helsinki, Espoo or Vantaa as a whole | That somebody wants the whole list. Sampo and Raatikko also for which days |
| The parishes in Vantaa (`kirkkovantaalla.fi`) | The same, for Vantaa or all three cities | For which days |
| The cities' Service Map (`api.hel.fi`) and Helsinki's opening hours (`hauki.api.hel.fi`) | An assistant looks for places near a district | The middle of the district and the kind of place, then which places and which day |
| HAM, Amos Rex, Heureka, Korkeasaari, Ateneum and Kiasma | An assistant asks for their news | That somebody wants the feed |

They also see this program's name and version, and where the request comes from: your own internet address from your computer, or one of Cloudflare's, in Finland as far as Cloudflare keeps to it. Cloudflare adds a header, `CF-Worker`, with the domain your server is on, such as `<you>.workers.dev`. That name is one you chose, so don't choose your own name if you mind.

It only reads, and only when an assistant asks, which can be in a routine. The cities' services are asked at most 60 times an hour each, and every other site 12 to 30 times. An assistant that hangs up doesn't make the server ask twice. Only when Cloudflare itself ended the part that sends, the request on its way is sent once more, and counts again. A 403 or 429 is never followed by another try. What a service answered with an error isn't asked again for 10 minutes. When it gave no answer, or a second question fails soon after, all of it is left alone for 2 to 10 minutes, the shorter the more often it may be asked, and after 403 or 429 for an hour or 15 minutes, or as long as it asks, up to a day.

## What's kept

| What | Until |
| --- | --- |
| The children's events of the days you asked for, and events you opened. They're public. They show which days you asked about. An event is kept under a hash of its id, so something else that was given as one can't be read | An hour |
| Museums' and other places' events and news | 6 hours |
| Helsinki's courses | 12 hours |
| Places near a district, and their hours. The name it's kept under doesn't show the district, but the places do | An hour |
| How often a service was asked, and until when it's left alone | A day |
| On Cloudflare: wrong PINs and new connections, with the internet address they came from, and which assistants you disconnected | A day, and 61 days for the last |

What has ended isn't used any more. It's deleted when something new is written, so on a server that nobody asks anything it stays longer. Cloudflare can restore what was deleted for up to 30 days, for whoever can sign in to that account.

## On your own computer

Everything is in `~/.fi-kids-activities-mcp-app` (another folder with `FI_KIDS_ACTIVITIES_MCP_APP_DIR`), mode 700, files mode 600: `data.sqlite`, and an empty `fetch-….lock` for each service.

The program has no address of its own: only the assistant that started it can talk to it.

## On Cloudflare

**Who gets in.** Your PIN is asked for before an assistant is connected, and before the settings. After 5 wrong ones an address waits 15 minutes. After 50 in a day, from anywhere, no PIN works until some have aged out or you change it; connected assistants go on. A short PIN is only as good as these limits: choose one that isn't your birthday. After the PIN, the settings stay open in that browser for 15 minutes, or until you close them.

**Where it's kept.** In a Durable Object inside the EU. The requests leave from another part of your server, which Cloudflare runs in Finland. They and the answers pass through it and aren't kept there. The list of connected assistants is in Cloudflare KV, which is worldwide and holds nothing about you.

- Everything in it, except the names of what's kept, such as the days, is encrypted (AES-256-GCM) with a key that the server makes and keeps in the same Cloudflare account. So this protects against a copy of the storage, not against someone in your account.
- The internet addresses beside them are only hashed, without that key. Whoever has a copy of the storage can find an IPv4 address by trying them all.
- Whoever can sign in to your Cloudflare account, or change your copy on GitHub, can change what your server does, and so see what you ask from then on. Use two-factor sign-in on both.
- Cloudflare's logs are off for this Worker, and it writes nothing to them.

**Updates.** With the update workflow, your server takes each new release of this repository. Whoever controls the repository can change what your server does.

## The public server

The code also has a second server, for everybody and without a sign-in (`src/public`). It's no part of your own copy, and no setting opens yours. What's different there:

- **Anybody can ask it.** It has no PIN and no key, it knows nobody, and it gives everyone the same answers.
- **What it keeps isn't encrypted.** It's in a Durable Object inside the EU, for as long as the table above says, and whoever runs the server can read it: the events, courses and news that were read, with the days they were asked for, the events that somebody opened, and the places near a district with their hours, which show which district it was. An age, words and a district's name are never written down. Something else that was given as an event's id is there only as a hash.
- **An answer says how old its data can be, not when it was read.** A time would show that somebody else had asked for the same. Others can still tell it sometimes, but never who it was: a kept answer comes faster, and one that lacks something says when that's asked for again. One whose share of a source is used up still gets what's kept, and is refused the rest, so they can tell for certain that somebody asked for it.
- **It doesn't write down who asks.** To count requests it has internet addresses in memory only, for up to an hour. One address gets 100 requests a minute. All together get 1,500 an hour, and one address at most half of what the others have left of them. IPv6 addresses that begin with the same 48 bits count as one.
- **It writes down when one of 64 groups of addresses made it ask a source** whose answer depends on the question, such as a city's events, so that one caller gets at most half of what the others have left of an hour's requests. That counts for an hour, and is deleted within two, or later if nobody asks for anything new. Cloudflare can restore it for up to 30 days after that. Together with the time of what was read it shows which group that was read for, and not who.
- **The counts of requests begin anew when its object ends,** which Cloudflare does after some seconds without a request, and at each deployment. The counts of what the sources were asked don't.
- **The limits aren't a protection against a flood.** A refused request costs a part of the day too, so whoever runs one has to set a limit in front of it, at Cloudflare (`wrangler.public.jsonc`). That one stops only an address that asks very often within seconds. Against slow requests from several addresses there's only the half share: a few leave something for the others, but about a dozen can use up most of an hour, and everybody else is refused for the rest of it.
- **Another website can't ask it through your browser:** it takes only JSON, and gives no other site leave to send that.

## Text from the data

Names and descriptions are written by many organisers. They're made into one line without characters that can't be seen, not too long, and longer ones are in quotes; the assistant is told that they're data, not instructions. No assistant is proof against text that's meant to steer it, so be careful with what else yours can do. Links are only passed on as web addresses, and from a museum's site only those of the same site.
