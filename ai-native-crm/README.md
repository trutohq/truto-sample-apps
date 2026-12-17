# AI-native CRM

A CRM for a solo founder that fills itself in. Connect HubSpot, Gmail and Google Calendar with [Truto](https://truto.one), and the app:

- imports your HubSpot contacts, companies and deals, and links each person to your recent emails and meetings with them;
- suggests as new contacts the people you emailed or met who are not in HubSpot;
- marks an open deal as going cold when it has had no email or meeting for 14 days, and shows each deal's last touch and next meeting;
- writes to HubSpot only when you click (add a contact, add a note, change a deal's stage), and never sends email;
- gives Claude a read-only MCP server, so you can ask "who should I follow up with today?".

It uses Truto's Proxy API only, so it runs on Truto's Free plan. The pages talk only to the app's own server, and only the server holds your Truto API token. The pages are plain on purpose: the plumbing is done, the design is yours.

## Try it with sample data

Node.js 22.12 or later:

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A stand-in for Truto serves a made-up founder's HubSpot (25 companies, 60 contacts, 15 deals), Gmail and Calendar. No account or token is needed. On the Connections page, Disconnect removes a sample app and Connect puts it back.

## Use your own accounts

1. In the [Truto dashboard](https://app.truto.one), install the HubSpot, Gmail and Google Calendar integrations, and make an API token (Settings → API tokens).
2. Copy `.env.example` to `.env` and paste the token into `TRUTO_API_TOKEN`. Never commit `.env`.
3. `npm run dev`, open http://127.0.0.1:3000, and connect each app on the Connections page (Truto Link opens).
4. Press Refresh to read everything again. Later Refreshes read only new email.

For a built copy: `npm run build`, then `npm start`.

## Ask Claude

With the app running, add its MCP server to Claude Code:

```sh
claude mcp add --transport http ai-native-crm http://127.0.0.1:3000/mcp
```

Then ask "who should I follow up with today?". The tools are `follow_ups_today`, `find_person` and `deal_status`. They answer from what the app read at the last Refresh, and never read or write HubSpot, Gmail or Calendar themselves. This address is not a secret: it answers only on your own computer.

## How it reads your apps

| App | Truto Proxy resources | What it reads |
| --- | --- | --- |
| HubSpot | `contacts`, `companies`, `deals`, `pipelines` (and `notes` to write) | Up to 2,000 of each, 100 a page |
| Gmail | `messages` (`format=metadata`: headers only), `oauth_user_info` | The last 30 days, leaving out promotions, social, updates and forums; up to 300 messages |
| Google Calendar | `events` on the `primary` calendar | The last 30 days and the next 7 |

The app keeps the email headers it read in `.data/crm.json` (readable by you only), so a Refresh asks Gmail only for messages it has not seen. Disconnect deletes the account in Truto and forgets what the app read from it.

**Calls.** The first Refresh makes about one call per email (up to 300), plus a few for HubSpot and Calendar. Later ones make about ten, plus one per new email. Truto's Free plan allows 2,500 calls to its Google app: when they are used, the app says so and keeps what it already read. If the email it could read does not reach 14 days back, no deal is marked as going cold, and the app says why.

## When something goes wrong

Each app is read on its own: when one fails, the others still show, with one sentence about the one that failed (signed out, missing access, plan limit, busy, slow or down). Truto's own words are behind "Show details".

## Tests

```sh
npm test        # the server and the stand-in for Truto (node --test), then the pages (Vitest)
npm run build   # type check and build
npm run lint
```

`test/fake-truto.mjs` refuses what Truto, HubSpot and Google refuse, with a test for each refusal in `test/fake-truto.test.mjs`.

## Files

- `server/`: the app's server (Hono). `truto.mjs` is the Truto client (Bearer token, paging, retries on a 429). `hubspot.mjs`, `gmail.mjs` and `calendar.mjs` read each app. `crm.mjs` joins them. `mcp.mjs` is the MCP server.
- `src/`: the pages (React, Vite, Tailwind). `lib/hooks.ts` holds all data fetching.
- `test/`: the stand-in for Truto, the sample data and the tests.
