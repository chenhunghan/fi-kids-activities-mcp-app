# fi-kids-activities-mcp-app: things to do with children in Helsinki, Espoo and Vantaa

Ask Claude, ChatGPT, Muse or another AI assistant what to do with your children this weekend. For example:

- What's on for a 5-year-old this weekend in Helsinki?
- Something free in Kallio tomorrow morning?
- Is there a puppet theatre or a concert for children next week?
- What can we do in Espoo between Christmas and New Year?
- When do they feed the rats at Heureka on Saturday?
- Which swimming courses for a 6-year-old begin in January?
- It's raining. Which libraries and pools near Tapiola are open today?
- Every Thursday evening, give me three ideas for the weekend.

Suomeksi: kysy tekoälyavustajalta, mitä lasten kanssa voi tehdä Helsingissä, Espoossa ja Vantaalla: tapahtumia, työpajoja, esityksiä ja näyttelyitä, ilmaisia ja maksullisia, sekä harrastuksia, leikkipuistoja, kirjastoja, uimahalleja ja luistelukenttiä. Voit kysyä suomeksi. Epävirallinen: kaupungit tai museot eivät ole tehneet tätä.

> **Unofficial.** No city or museum made, checked or approved it.

> **It doesn't know everything.** Look at the event's own page before you go: times change, and shows sell out.

## Where the events come from

- **Helsinki's and Espoo's event calendars.** Vantaa's libraries are in Helsinki's.
- **Museums:** the family events on [Museot.fi](https://museot.fi/lapsiperheille.php), a museum calendar, and the events of HAM and Amos Rex.
- **Theatres and others:** Sampo, Raatikko, Kapsäkki, Hurjaruuth, Svenska Teatern, Cirko, Heureka's programme for the day, the museums Merkki, Aviation Museum and Theatre Museum, the parishes in Vantaa, and NetTicket's shows for children.
- **News** of HAM, Amos Rex, Heureka, Korkeasaari, Ateneum and Kiasma.
- **Hobbies:** Helsinki's and Espoo's courses. Whether there's room isn't known.
- **Places near your district, with their opening hours:** playgrounds, libraries, pools, outdoor rinks, sledding hills and youth centres, from the cities' Service Map.

An answer looks like this (the events are invented):

> For children, Saturday 26 – Sunday 27 December 2026, Helsinki, Espoo and Vantaa. Found 9 on these days, 1 regular session and 3 that run for longer.
>
> Saturday 26 December
> - 12:00–16:00 Keppihevosajelua · Mallikirjasto, Helsinki · free · helsinki:sleigh
> - 15:00 Nukketeatteri: Keksitty kettu* · Teatteri Keksitty, Helsinki · 18 € · helsinki:show
>
> Sunday 27 December
> - 10:30–11:00 Satutunti · Mallikirjasto, Helsinki · free · ages 3–6 · helsinki:story

It says no more than the calendars do. Many events have no price or ages there, and then it says so.

## What isn't in it

Other towns, Vantaa's own calendar and hobbies, Facebook, Tiketti, cinemas, parishes outside Vantaa, and most places' own pages. An answer names what couldn't be looked up, so a short list isn't taken for all there is.

## Two ways to run it

Both do the same, and are free.

| | [On Cloudflare](#on-cloudflare) | [On your own computer](#on-your-own-computer) |
| --- | --- | --- |
| Works with | any assistant, also on your phone and the web | assistants on that computer |
| Works while | always | the computer is on |
| You need | a Cloudflare and a GitHub account | [Node.js](https://nodejs.org) 22.19 or newer |

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this program on GitHub, and runs your server from it.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/fi-kids-activities-mcp-app)

1. Press **Deploy to Cloudflare**, log in, and connect GitHub when it asks. Tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a new PIN that only you know, at least 6 characters. Leave everything else as it is, and press **Deploy**.
3. Open your server's address, `https://fi-kids-activities-mcp-app.<you>.workers.dev`. It shows how to add it to your assistant.
4. On the same page, open **Settings**, then **Updates**, and follow the steps.

Never type your PIN into a chat: your server asks for it on its own page.

### Updates

Your copy looks for a new version every day, and Cloudflare then updates your server. Your PIN and assistants stay. To update at once: your copy on GitHub, then *Actions* → **Update fi-kids-activities-mcp-app** → *Run workflow*.

Whoever controls this repository can then change what your server does. Turn updates on only if you trust that. Without them your server stays as it is, also when a calendar changes and it stops working.

### Removing it

1. In Cloudflare, open the Worker's **Bindings**, and note the name of the KV namespace behind `OAUTH_KV`. It holds which assistants are connected.
2. Delete the Worker, and then that namespace, under **Storage & databases → KV**: it isn't deleted with the Worker.
3. Delete your copy on GitHub.

## On your own computer

For assistants that run on that computer, such as Claude Code and Claude Desktop. It isn't on npm, so you build it yourself, with [Git](https://git-scm.com) and Node.js:

```sh
git clone https://github.com/chenhunghan/fi-kids-activities-mcp-app.git
cd fi-kids-activities-mcp-app
npm ci && npm run build:local
```

For Claude Code, then run this in the same folder:

```sh
claude mcp add --scope user kids -- node "$PWD/dist/index.js"
```

For another assistant, add a local (stdio) MCP server there, with the command `node` and the full path of `dist/index.js`.

**To update,** run `git pull && npm ci && npm run build:local` in the folder, and restart your assistant.

**To delete it,** run `node dist/index.js reset` in the folder, which deletes what it kept. Then remove the server from your assistant, and delete the folder.

## A server for everybody

The code also has a public server, which anyone can use without a PIN. Your own copy isn't one, and no setting makes it one. What's different there:

- There's nothing to sign in to and nothing to set. The tools and the sources are the same.
- Everybody shares its limits, so in a busy hour days that nobody has asked about yet may have to wait.
- What it keeps isn't encrypted. It doesn't keep who asks: [SECURITY.md](SECURITY.md#the-public-server).
- It passes on what it reads to anyone who asks. Which licence was found for each source is in [public.json](public.json).

How to run one is in [wrangler.public.jsonc](wrangler.public.jsonc).

## Who learns what

- **Your children's ages, your part of the city and your words stay on your server.** It writes down none of them, and keeps no log.
- **The calendars and places learn that somebody asks,** and some of them for which days.
- **For places near you, only a point in the middle of your district is sent.** It never asks for your address.
- **The server does nothing by itself.** It asks only when your assistant does, and that can be a routine you've set up.
- **The company behind your assistant sees everything** you ask and the answers.

Details: [SECURITY.md](SECURITY.md).

## When something is wrong

- **"NOT ALL"**: a calendar or a place's site didn't answer. The rest is there. Ask again in a few minutes.
- **An event is missing**: it may not be in these calendars, or not marked as one for children. Tell your assistant to search the web too.
- **A time or a price is wrong**: the organiser wrote it into the calendar. Its own page knows best.
- **You forgot your PIN**: in Cloudflare, open your Worker, then *Settings* → *Variables and Secrets*, and change `OWNER_PIN`.

## Development

```sh
npm ci
npx playwright install chromium
npm run check && npm run lint && npm test
npm run dev                    # the Worker on this computer; put OWNER_PIN in .dev.vars first
```

The tests never reach the real services: [test/emulator](test/emulator) imitates them, with invented events. [AGENTS.md](AGENTS.md) says how the program is built and how to add a source, [docs/sources.md](docs/sources.md) what was seen of each, and [docs/STATUS.md](docs/STATUS.md) what's known, guessed and planned.

## Licence

The program: [MIT](LICENSE). The events, courses and places: City of Helsinki, City of Espoo and the Service Map of the cities, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), shortened and put in order by this program. For the opening hours, from Helsinki's own service, we found no licence.

The pages of museums, theatres, the parishes, NetTicket and Museot.fi are read when an assistant asks. They have no open licence, so an event is shown with its link and only what helps to choose: name, days and times, place, price, ages and at most 300 characters of its text. Ateneum's and Kiasma's news feeds are read when an assistant asks for them, though the sites' robots.txt closes them to other programs; nothing else of these two sites is. We found no terms that forbid reading the others like this, and not every place says anything about it. Whether you want to use it is your decision.
