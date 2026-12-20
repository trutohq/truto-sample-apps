# Run Truto Wrapped on your own Truto account

You are a coding agent. This folder already holds **Truto Wrapped**: a year in review, told as a short animated story, made from how a person or a team works in GitHub, Slack, their ticket tool and their calendar. It reads those tools through Truto's unified APIs and works from a web page and from Claude over MCP. Your job is to run it on the person's own Truto account, check it works, and, if they want, put it online on Cloudflare.

A developer can follow this file by hand too. Every step says how to check it.

## 0. Before you start

Ask the person three things, and wait for the answers:

1. **Whether they have a Truto API token.** If they have none, help them get one (section 2). Do not ask for the token itself. Make `.env` from `.env.example`, and ask them to paste the token in themselves, as `TRUTO_API_TOKEN=<YOUR_TRUTO_API_KEY>`. Never print the token, log it, commit it or put it in code.
2. **Which tools their team uses**, from: GitHub, GitLab, Bitbucket, Slack, Jira, Linear, Asana, ClickUp, monday.com, Shortcut, Wrike, Google Calendar, Outlook. Install only those in Truto (section 2).
3. **Whether to put it online**, or only run it on their computer. Online needs a Cloudflare account on the Workers paid plan (section 6).

Then work through the sections in order.

## 1. What it does

- **Setup page** (`/`): pick "Just me" or "My team", connect tools through Truto's connect screen, pick Slack channels, build, then hide cards, design a character or delete the Wrapped. The page's address (`/?t=<id>`) is the admin key.
- **Story** (`/w?s=<share>`): up to ten cards (busiest hour, longest pull request, Friday nights, top reactions, top repos and so on), a saved image of the last card, and a share link. `/w` with no `?s=` plays a labelled sample.
- **Connect page** (`/connect?c=<key>`): the link Claude gives. Its key only connects tools, and stops working after a day.
- **MCP server** (`/mcp`): the same Wrapped from Claude or any MCP client, in three steps: a card of questions, one link through every sign-in, a last card that starts the build.
- **Builds** run as a Cloudflare Workflow, so nobody keeps a tab open. Each tool connection is deleted from Truto as soon as the build finishes; only card totals are kept.

The structure of the code is in `README.md`.

## 2. Truto setup

### Get an API token

- Sign up at https://app.truto.one/signup.
- Wrapped reads through the unified APIs, which need the Pro add-on. A Free account gets a 30-day trial of it; without it Truto answers 402 `unified_add_on_required`.
- Make a token in the dashboard under **Settings → API tokens**, in the `development` environment, or run `truto login` with the Truto CLI. It goes in `.env` only; `.env` is in `.gitignore`.

### Install the tools and unified APIs

In the same environment as the token:

1. In **Catalog**, install each tool the person named. Where a tool's sign-in uses OAuth, Truto's own app works to start with. For their own OAuth app, open **Integrations → <tool> → Authentication**, turn on **Use your own OAuth settings**, add the redirect URL shown there to the tool's app, and paste its client ID and secret.
2. Install the unified APIs **CI/CD**, **Ticketing**, **Instant Messaging**, **Calendar** and **User Directory**.
3. If they skip a tool, take it out of `TOOLS` in `src/lib/tools.ts`, so the pages and Claude don't offer it.

Each sign-in asks only for the permissions in `src/lib/tools.ts` (`scopes`). The one write is Slack's `channels:join`: Slack's bot can only read a channel it is in, so it joins the public channels the person picks, and Slack posts "joined" there.

**Slack outside its Marketplace:** in another company's workspace, Slack lets an app that is not in its Marketplace read 15 messages a minute. Truto's shared Slack app is not listed, so for other workspaces the build notices on its first call, leaves the Slack cards out and says why. The person's own workspace is not limited.

### Tenants

Each Wrapped is a Truto tenant named `wrapped-<share id>`. The server makes link tokens for it, and accepts a connected account only if its `tenant_id` matches. The browser never sees the API token.

### Anything else

Read https://truto.one/docs/llms.txt, or connect the docs MCP server `https://docs-mcp.truto.one/mcp`.

## 3. Run it with fake data first

Use Node.js 22.12 or later.

```bash
npm install
cp .env.example .env    # then set TRUTO_MOCK=1 in it
npm run dev             # http://localhost:5191
```

With `TRUTO_MOCK=1` nothing calls Truto and no token is needed: **Connect** makes stand-in accounts at once, and a build makes up a year. Check:

- `/w` plays the sample story.
- On `/`, start a Wrapped, connect GitHub and Slack, pick a channel, build. The story opens with made-up numbers.

Then run the checks: `npm test`, `npm run typecheck`, `npm run lint`.

## 4. Run it on the real account

Remove `TRUTO_MOCK=1` from `.env`, make sure the person has pasted `TRUTO_API_TOKEN`, and restart `npm run dev`. Ask them to connect their own tools on `/` (the sign-ins are theirs to do) and build. A year of GitHub for one person takes a minute or two; a big team's can take ten.

`TRUTO_API_URL` changes the API address, if their Truto team uses another one.

**Photos are off unless `PHOTOS=1`.** With it, the person's own profile photo can become a pixel head, and from Claude their character (or up to 18 teammates, from Slack photos) is drawn to look like them. Truto's own site runs without it, so it reads no photos and points people here instead. Ask the person before turning it on, and for an online copy set it in `wrangler.jsonc` under `vars`.

To work on cards without spending the tools' rate limits: build once with `TRUTO_RECORD=1` (answers are saved locally, without text), then use `TRUTO_REPLAY=1` (no token; every read comes from the recordings). Never set either online.

## 5. Use it from Claude

```bash
claude mcp add --transport http truto-wrapped http://localhost:5191/mcp
```

Then ask Claude for your Wrapped. Online, use `https://<your-worker>/mcp`; claude.ai can add it as a custom connector.

## 6. Put it online (Cloudflare)

Needs the Workers paid plan: builds call the tools hundreds of times and run for minutes, past the free plan's limits.

1. `npx wrangler login`
2. `npx wrangler kv namespace create WRAPPED`, and put its id in `wrangler.jsonc` in place of the one there. Put their own address in `routes`, or remove `routes` to use the free `*.workers.dev` address.
3. `npx wrangler secret put TRUTO_API_TOKEN`, and let the person paste the token at the prompt.
4. Change the analytics (section 7) before anything goes live.
5. `npm run deploy`. It creates the Worker, its Durable Objects, the build Workflow and an hourly clean-up of connections nobody built with.

Check: the Worker's address plays `/w`, a real build works, and `<worker>/mcp` answers in Claude.

`npm run build` copies `.env` into `dist/` for local preview. Wrangler does not upload it, but never share the `dist` folder.

## 7. Make it theirs

- **Analytics:** `src/lib/analytics.ts` sends four events to Truto's own Google Analytics (`G-5M3MTSW736`). Put the person's own measurement ID there, or remove the `track(...)` calls in `src/main.tsx` and `src/player/play.js`. The events carry only the piece's name and the page address without its query, never names or account data.
- **Links:** `src/lib/links.ts` holds the story's share link and the links to truto.one. Keep the "Built with Truto" badge unless the person says otherwise.
- **Link preview:** the `og:` tags in `index.html`, and `public/og.png` (1200×630) for the home page. A shared story gets its own picture, drawn by `src/lib/og.ts` with the font in `src/lib/og-font.ts`.

## 8. Rules

- The token lives only in `.env` (local) or the Worker's secret (online). Never in the browser, a log, an error message or git.
- The admin id (`?t=`) and connect key (`?c=`) work like passwords. Only the share link (`?s=`) is for sharing. Logs show the route and the status, never the address or a Truto error body.
- Only counts and timestamps are kept. Message text, ticket names and event titles arrive in Truto's answers and are never used, logged or saved.
- Photos only with `PHOTOS=1`, and then only after a yes: the person's own, or the team's Slack photos. Only a 36-pixel picture or a drawn character is kept.
- Don't delete the person's Truto connections or data unless they ask; a build deletes its own when it finishes.

## 9. Done when

- [ ] `npm test`, `npm run typecheck` and `npm run lint` pass.
- [ ] With `TRUTO_MOCK=1`, a Wrapped builds on `/` and its story plays.
- [ ] With the real token, the person connects a tool, builds, and the story shows their own numbers.
- [ ] After the build, the tool's connection is gone from Truto's **Integrated accounts**.
- [ ] `/w?s=<wrong id>` says the story isn't there, with a "Make your own Wrapped" link.
- [ ] From Claude, "make my Wrapped" asks its questions, gives one connect link, and ends with the story link.
- [ ] Online: the Worker plays a real story, and the analytics ID is theirs or removed.
- [ ] `git status` shows no `.env` and no `.dev.vars`.
