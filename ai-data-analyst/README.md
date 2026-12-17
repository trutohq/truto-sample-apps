# AI data analyst: ask questions about your HubSpot, Stripe and Zendesk data

Connect HubSpot (deals), Stripe (payments and revenue) and Zendesk (support tickets) through Truto, then ask questions in plain words: "Which open deals are stuck?", "Do customers with open tickets pay later?". Claude answers with a short text, a chart and the rows behind it. It works out every number with tools over the data, never in its head, and the app flags any number in the answer that the data does not hold.

The app is read-only: it never writes to any app. It reads through Truto's **Proxy API** only, so it runs on Truto's **Free plan**. Each app works on its own: connect one, two or all three.

This is the basic version: plain screens, no sign-in, data kept in memory.

![The Ask page, with a chart](docs/screenshots/ask-chart-desktop.png)

## Try it in 1 minute, with sample data

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. The demo needs no Truto account and no Anthropic key. A local stand-in for the Truto API serves the data of **Loomwork**, a made-up B2B software company: 40 HubSpot deals, 190 Stripe charges and 300 Zendesk tickets.

Six ready-made questions answer with the same code Claude's answers use. Two stories are in the data to find:

- **Northpeak Logistics**, a large customer, opened 72 support tickets and then cancelled.
- **Halvorsen Freight**'s $180,000 enterprise deal has been stuck in "Contract sent" for over 70 days.

Questions you type yourself are off in the demo: they need an Anthropic API key.

To see how the app copes with a missing app, connect only some of them: `DEMO_APPS=hubspot,stripe npm run demo`.

## Before you start

- Node.js 22.12 or later.
- A Truto account (the Free plan is enough): https://app.truto.one
- An Anthropic API key, for questions you type yourself: https://console.anthropic.com. Without it, the six ready-made questions still work.

## 1. Set up Truto

1. In the Truto dashboard, install the **HubSpot**, **Stripe** and **Zendesk** integrations in your environment (Integrations → find each one → Install).
2. Make an API token: Settings → API tokens.

## 2. Run the app

```sh
cp .env.example .env    # then fill in TRUTO_API_TOKEN and ANTHROPIC_API_KEY
npm install
npm run dev             # pages on http://127.0.0.1:3000, server on 127.0.0.1:3001
```

For a built copy: `npm run build && npm start` (http://127.0.0.1:3000).

## 3. Try it

1. Open **Connections** and click **Connect HubSpot**, **Connect Stripe** or **Connect Zendesk**. Truto Link opens; sign in to the app there.
2. The app reads the connected app's records. **Read the apps again** reads them again later.
3. Open **Ask**. Click a ready-made question, or type your own.

## How it works

| Part | What it does | Truto part it uses |
|---|---|---|
| Connections | Connects each app with Truto Link, and lists the tenant's connected accounts. | `POST /link-token`, `GET /integrated-account`, `@truto/truto-link-sdk` |
| Reading | Reads each account's records once, page by page, and keeps them in memory per account. Up to 5,000 records a list; the answer says when it left records out. | Proxy API: HubSpot `deals`, `companies`, `pipelines`; Stripe `customers`, `charges`, `refunds`, `invoices`, `subscriptions`; Zendesk `tickets`, `organizations` |
| Joining | Joins the apps by company domain: HubSpot companies, Stripe customers' email domains and Zendesk organizations' domains. Personal email domains (gmail.com and the like) join nothing. | |
| Asking | Claude gets the tables' names and columns, not the data. It runs queries and calculations with tools, and the server runs them on the data. The answer's chart and rows come from those results. | Anthropic Messages API |
| Number check | Every number in Claude's text must be in a result it got. The page lists any other number, so you can check it. | |

The browser talks only to the app's server. Only the server holds the Truto token and the Anthropic key. Claude never sees the Truto token or the account ids. Record text (ticket subjects, deal names) goes to Claude as data, and the page shows it as plain text.

The server takes requests only on 127.0.0.1 and localhost, and only from its own pages.

## If something goes wrong

The app says what went wrong in plain words, with the details behind **Show details**.

| You see | What to do |
|---|---|
| Truto didn't accept the app's API token | Check `TRUTO_API_TOKEN` in `.env`, and that the token is for the environment where the apps are connected. |
| An app signed this app out | Click **Reconnect** on the Connections page. |
| A plan limit | The Truto dashboard shows your plan's use. The app does not retry plan limits. |
| An app or Truto is busy | The app waits and retries a rate limit by itself (Retry-After). If it still fails, try again in a minute. |
| Free questions are off | Add `ANTHROPIC_API_KEY` to `.env` and start the app again. |
| Claude took too long | Each call to Claude has 60 seconds, and each question 3 minutes. Ask a narrower question. |

## Tests

```sh
npm test        # the server's tests, then the pages' tests
npm run lint
npm run build
```

The server's tests run against stand-ins for Truto (`test/fake-truto.mjs`) and Anthropic (`test/fake-anthropic.mjs`). Each stand-in refuses what the real service refuses, with a test for each refusal. The tests check each ready-made answer against numbers worked out from the sample data by hand, and check that no token or key reaches Claude, a log or the page.

## The code

| Folder | What is in it |
|---|---|
| `server/` | The app's server (Hono): the Truto client, the readers for each app, the query engine, Claude's tool loop and the six ready-made questions. |
| `src/` | The pages (React, Tailwind, Recharts). |
| `test/` | The server's tests, the stand-ins and the sample data. |
| `scripts/` | `npm run dev` and `npm run demo`. |

## License

MIT
