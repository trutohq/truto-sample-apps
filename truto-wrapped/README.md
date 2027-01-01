# Truto Wrapped

A Spotify-Wrapped-style year in review for a team, built from its work tools through Truto's unified APIs. See one at [wrapped.builtwithtruto.dev](https://wrapped.builtwithtruto.dev).

## Run your own

Try it with made-up data first. It needs Node.js 22.12 or later, and no account or token:

```bash
git clone https://github.com/trutohq/truto-sample-apps
cd truto-sample-apps/truto-wrapped
npm install
npm run demo          # http://localhost:8787, or the address it prints
```

For your own numbers, you need:

- A [Truto account](https://app.truto.one/signup) with the unified APIs: the Pro add-on, or its 30-day trial on the Free plan.
- For Slack cards, your own Slack app. One link fills it in for you.
- To put it online, a Cloudflare account on the Workers paid plan.

Your copy uses your own Truto team: the connections, usage and data stay there, separate from wrapped.builtwithtruto.dev. After the 30-day trial, new builds need the Pro add-on.

**[SETUP.md](SETUP.md) has every step.** Follow it by hand, or open this folder in your coding agent and say "Follow SETUP.md".

## How it's built

Vite + React + TypeScript + Tailwind for the pages, and a Hono API, all served by one Cloudflare Worker (`wrangler.jsonc`): each Wrapped in its own Durable Object, links and build progress in KV. In dev, the Cloudflare Vite plugin runs the same Worker locally.

- `src/main.tsx`: picks the page. `/w` is the story, anything else is setup.
- `src/app/Setup.tsx`: setup page. Start a Wrapped, connect tools with Truto's Connect UI (Link SDK, vendored in `src/vendor/`), pick Slack channels, build, hide cards, share, delete.
- `src/app/Maker.tsx`: "Make it you", where someone builds their own character. The choices live in `src/lib/look.ts`, which also makes the 18 neutral people in a team's story. The made-up people in the sample and on the start page are in `src/player/team.js`.
- `src/app/Player.tsx`: the share page. `/w?s=<share>` plays real numbers; with no `?s=` it plays the labelled sample. The story itself is `src/player/play.js` (plain JavaScript and Web Animations), its video is `src/player/video.js`, sprites and sound from `src/engine/`.
- `src/player/avatar.js`: puts that portrait on your character.
- `src/worker.ts`: the JSON API (Hono), and the MCP server at `/mcp`.
- `src/build.ts`: builds run as a Cloudflare Workflow, so the tab can be closed. Progress is kept in KV as `progress:<id>`; a build that is silent for 3 minutes counts as stopped.
- `src/mcp.ts`: the same for Claude and other AI apps, in three steps: one card of questions (apps by category, just me or my team), one link (`/connect?c=…`, its own key that only connects tools and lasts a day) that walks through every sign-in and lets people skip one, and one last card (name, channels) whose answer starts the build. Every answer carries the next step, and `get_wrapped` can wait up to 40 seconds, so nobody types "done". Nothing but the photos can be deleted from there.
- `src/lib/face.ts`: turns a profile photo into a small pixel portrait while the Wrapped is built. GitHub's default patterns and initials are skipped.
- `src/lib/tools.ts` lists the tools, and `src/lib/sources.ts` knows how each wants to be asked. Not tried on real accounts yet: everything but GitHub and Slack. GitLab counts a person's approvals as reviews and has none for a team; Bitbucket has no reviews, and its merge dates are the last change to a merged pull request.
- `src/lib/teams.ts`: server logic. A Wrapped is stored as `team:<id>` in its own Durable Object (`src/lib/teamstore.ts`, removed after a week if never built) (card totals, the character you made, the pixel photo if you chose it, and pictures of custom emoji on the reactions card), with `share:<id>` in KV and `connect:<key>` in a Durable Object pointing at it.
- `src/lib/collect.ts` reads a year from Truto; `src/lib/aggregate.ts` turns it into card numbers. Raw records only live in memory during a build.

## Big teams

- **GitHub**: pull requests come with their reviews, up to 100 in one GraphQL call through Truto's passthrough (`githubPulls` in `src/lib/sources.ts`). About 9,300 pull requests and 9,200 reviews took 215 calls and 80 seconds, with the same numbers as one call per pull request. If GitHub refuses GraphQL or its points run out, the build reads reviews one pull request at a time again: 3,000 an hour, with the story playable meanwhile and the reviewer card added at the end.
- **Slack**: 999 messages a call (`readChannel`). A channel with more than 5,000 messages is read in windows side by side. One with more than about 20,000 is counted from every fourth week of the year, and its numbers are rounded and say "about". On a real channel made ten and fifty times bigger, the totals were within 12%.
- **Slack's limit for apps outside its Marketplace**: in other companies' workspaces, Slack gives such an app 15 messages a minute ([changelog](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps/)). Truto's shared Slack app has no Marketplace page, so expect this for customers. If the app is already in a channel, this is noticed right after Slack is connected; otherwise the build notices on its first call. Either way the Slack cards are left out with the reason, and a Wrapped with only Slack asks for code or tickets as well. Made through an AI app that can open files and run code, a Slack owner or admin is offered another way once: export the public channels (possible on every Slack plan), let the AI app count the ZIP where it is, and add up to three cards from the totals with `set_extra_cards`. The file never comes to Wrapped.
- In dev, restarting the server loses a build that is waiting for GitHub's next hour. Build again.

## Run

```bash
npm install
npm run demo          # http://localhost:8787 with made-up data: no Truto account or token
npm run dev           # http://localhost:5191 with your .env (KV is emulated locally in .wrangler/)
npm test
npm run typecheck
npm run lint
```

To use it from Claude Code: `claude mcp add --transport http truto-wrapped http://localhost:5191/mcp`, then ask for your Wrapped.

Settings come from `.env` (copy `.env.example`; a `.dev.vars` file would replace it, so keep only one): `TRUTO_API_TOKEN`, `TRUTO_API_URL` (default `https://api.truto.one`), `TRUTO_MOCK=1` (fake Truto, no token).

Working on cards, type or pace without spending GitHub's rate limit: run one real build with `TRUTO_RECORD=1` (answers are saved to the local KV, text fields dropped), then set `TRUTO_REPLAY=1` (no token needed; Connect makes stand-in accounts and every read comes from the recordings).

Deploy (needs the Workers paid plan: the free one allows 50 outside calls per build): `wrangler kv namespace create WRAPPED`, put its id in `wrangler.jsonc` and your own address in `routes` (or remove `routes` for a `*.workers.dev` one), `wrangler secret put TRUTO_API_TOKEN`, then `npm run deploy`. Never set `TRUTO_RECORD`, `TRUTO_REPLAY` or `TRUTO_MOCK` there. `npm run build` copies `.env` into `dist/truto_wrapped/.dev.vars` for local preview; wrangler does not upload it, so don't share the `dist` folder.

## Truto setup (once, in the Truto environment the token belongs to)

1. Install every tool in `src/lib/tools.ts` (GitHub, GitLab, Bitbucket, Slack, Jira, Linear, Asana, ClickUp, monday.com, Shortcut, Wrike, Google Calendar, Outlook), each with its OAuth app where it has one. Remove from that list what you don't install.
2. Install the unified models: CI/CD, Ticketing, Instant Messaging, Calendar.
3. Slack: use your own Slack app, made in your own workspace, or Slack's limit leaves the Slack cards out (`SETUP.md`, section 2, has a link that fills in the whole app). Its `emoji:read` scope shows custom emoji as pictures; without it they show as their name.
4. Branding: set the Connect UI name and icon to Truto Wrapped.

Each Wrapped is a Truto tenant `wrapped-<share id>` (never the admin id, which Truto's sign-in could show). The server accepts an integrated account only if its `tenant_id` matches.

## Privacy

- Photos are off unless `PHOTOS=1` (Truto's own site runs without it; the page and Claude point to this repo instead). Everything below about photos applies only with it on.

- Reads timestamps, counts, review authors' logins and channel names. Message text, event titles and ticket names arrive in the same answers from Truto; they are never used, logged or saved.
- Team mode through Claude: after a yes, Claude draws up to 18 teammates from their Slack photos. Until it has, only the photos' addresses are kept; afterwards only the chosen hair, clothes and so on.
- Personal mode: your own profile photo (Slack's, or GitHub's without it) is read only if you tick "Use my profile photo" on the page. Through Claude you choose: drawn to look like the photo (Claude gets the photo once, picks the closest hair, glasses, clothes and so on, and the photo is never saved), the photo itself, or a character without it. It is turned into a 36-pixel picture while your Wrapped is built, and only that is saved. Turning it off deletes it. 
- Team mode: teammates' photos are read only if someone turns on "Use our Slack photos". Whoever connected Slack and the people who wrote most in the chosen channels, up to 18, are shown as pixels, without names. Guests, bots and people who left are skipped, and anyone can be removed, which deletes their pixels and keeps them out of later builds.
- Cards of their own (`set_extra_cards`, from any MCP app): up to 5 cards (plain text and one emoji, drawn as pixel art in the card's scene) about anything the person picks, made from whatever the assistant can reach (its other connectors, local files such as Claude Code's or Cursor's logs, a search), or from a connector it asks them to add. The assistant works out the numbers where it runs and sends only totals and short labels; the server keeps only the card text, checked for length, and the assistant adds only the cards the person picks after seeing their exact text, since anyone with the story link sees them. Nothing is added unless they choose it.
- The reviewer card stays off until the admin types a display name and ticks that the person said yes.
- The Truto integrated accounts are deleted as soon as a build finishes. Exception: if GitHub's rate limit cut the reviews short, they stay while the build waits an hour and reads the rest by itself (the PRs already read are kept as timestamps only). Disconnecting a tool stops that.
- "Delete my Wrapped" deletes the saved totals, any remaining connection and the share link.
- Personal mode finds your PRs and reviews with GitHub search scoped to you and the year, not by paging every repo.
- The team id in the setup URL is the admin key. The share id only reads the kept cards.

## Not done yet

- Reopened-ticket card: needs status history (Jira changelog via Proxy API).
- Microsoft Teams: not wired. GitLab, Bitbucket and the ticket tools other than Jira are untried on real accounts.
- No auth beyond the unguessable Wrapped link, and calls are only limited per address (200 a minute, 1,000 for MCP).
- Image per card (the summary card exports as a PNG).
- KV can show build progress up to a minute late away from where it was written.
