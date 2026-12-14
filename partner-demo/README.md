# Truto partner demo: a client app with a CRM, an accounting app and an AI agent

This sample shows how a firm builds a client project on Truto. The client's users connect their CRM (HubSpot) and their accounting app (QuickBooks Online). The app shows their contacts and unpaid invoices. An AI agent then answers questions across both apps through two per-account MCP servers.

Your code does not store a token, refresh a token or page through an app's API. Truto does that.

It runs on Truto's **Free plan**, for as long as you like: it uses the Proxy API and per-account MCP servers, which every plan includes.

## What you build

| Screen or part | What it does | Truto part it uses |
|---|---|---|
| **Connect apps** page | The user connects HubSpot and QuickBooks. | Truto Link (`@truto/truto-link-sdk`) |
| **Customers** page | Lists CRM contacts next to their unpaid invoices. | Proxy API |
| **Agent access** page | Creates a read-only MCP server for each connected app and shows the setup for Claude Code or Cursor. | Per-account MCP servers |
| Webhook endpoint | Saves each account when it connects. Marks an account "Reconnect" when its sign-in stops working. | Truto webhooks |

## Before you start

- A Truto team. Sign up free, with no card, at [app.truto.one/signup](https://app.truto.one/signup).
- [Node.js](https://nodejs.org/en/download) 22.12 or later.
- A HubSpot account you can connect. A free HubSpot account works.
- An [Intuit developer account](https://developer.intuit.com/) with a QuickBooks sandbox company (free). ([QuickBooks guide](https://truto.one/docs/integration-guides/quickbooks))
- A tunnel to your machine, so Truto can reach your webhook endpoint: [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) or [ngrok](https://ngrok.com/download).

## 1. Set up Truto

1. In the [Catalog](https://app.truto.one/catalog/integrations), install **HubSpot** and **QuickBooks** in your `development` environment.
2. Give QuickBooks your own Intuit app. On the Free plan, Truto's own QuickBooks app works only during your first 30 days; your own app keeps working.
   1. Sign up at the [Intuit developer portal](https://developer.intuit.com/) and create an app. Sign-up asks for a workspace name and a legal name and address: your own name and address are fine. Intuit shows a note about platform fees; they apply to apps used in production, not to the sandbox this demo uses. Truto asks for the accounting scope (`com.intuit.quickbooks.accounting`) when you connect, so you don't need to pick one on the app.
   2. In the app's development keys, add the redirect URI `https://api.truto.one/connect/quickbooks/callback` and click **Save**. Without Save, connecting fails with Intuit's "redirect_uri is invalid".
   3. In Truto, open **Integrations → QuickBooks → Authentication**, turn on **Use your own OAuth settings**, paste the app's Client ID and Client Secret, and click **Save**. ([Overriding OAuth credentials](https://truto.one/docs/guides/integrations/overriding-oauth-credentials))

   HubSpot uses Truto's own HubSpot app, so it needs nothing more.
3. Create an API token in **Settings → API tokens**, in the same environment. ([Creating API tokens](https://truto.one/docs/guides/api-tokens/creating-api-tokens))
4. In a terminal of its own, start your tunnel to port 3000, for example `cloudflared tunnel --url http://127.0.0.1:3000`, and keep it running while you use the demo. Create a webhook to `https://<your-tunnel>/webhooks/truto` for the `integrated_account` events, turn on its **Active** switch (it is off by default, and no events arrive without it), and copy its signing secret. A quick tunnel gets a new address each time it starts: when it does, change the webhook's URL to the new one. ([Creating a webhook](https://truto.one/docs/guides/webhooks/creating-a-webhook-through-ui))

## 2. Run the app

```bash
git clone https://github.com/trutohq/truto-sample-apps.git
cd truto-sample-apps/partner-demo
cp .env.example .env   # set TRUTO_API_TOKEN and TRUTO_WEBHOOK_SECRET
npm install
npm run dev            # http://127.0.0.1:3000
```

`.env` is in `.gitignore`, so your token never goes into git.

## 3. Try it

1. Open `http://127.0.0.1:3000`. You are on **Connect apps**.
2. Click **Connect HubSpot** and allow access. Then click **Connect QuickBooks**, choose **Sandbox**, and pick your sandbox company.
3. Open **Customers**. You see each contact with their unpaid invoices. Contacts and QuickBooks customers are matched by email, then by company name. If none match, add a HubSpot contact with the email of a sandbox customer that has an open invoice.
4. Open **Agent access** and click **Create MCP servers**.
5. Copy the two commands into Claude Code, or the JSON into Cursor. Each URL is shown once.
6. Ask the agent: "Which of my HubSpot contacts have an unpaid QuickBooks invoice?"

## How it works

```
Browser ── link token ──> Truto Link ──> HubSpot, QuickBooks
   │
   ▼
App server ── API token ──> api.truto.one ──> HubSpot, QuickBooks
   ▲                            │
   └──── signed webhooks ───────┘

AI agent ── MCP (one server per connected account) ──> api.truto.one
```

- The server creates link tokens (`POST /link-token`). The browser never sees the API token.
- The demo user is one Truto tenant, `northwind-dental` (set `DEMO_TENANT_ID` in `.env` to change it). The tenant owns the HubSpot and the QuickBooks account.
- The **Customers** page reads `GET /proxy/contacts` (with `properties=email,firstname,lastname,company`, because HubSpot leaves out `company` unless asked), `GET /proxy/customers` and `GET /proxy/invoices`, following `next_cursor`, and joins them in [`src/integrations.mjs`](src/integrations.mjs). The Proxy API returns each app's data as the app sends it.
- If an app rate-limits a call, Truto passes the `429` on. The app waits as long as `Retry-After` says, then tries again ([`src/truto.mjs`](src/truto.mjs)).
- The webhook endpoint checks `X-Truto-Signature` on the raw body, drops repeated deliveries, and keeps each account's status ([`src/webhooks.mjs`](src/webhooks.mjs)). The **Connect apps** page also reads the accounts from Truto, so it works before your webhook is set up.
- The MCP servers are read-only (`"methods": ["read"]`) and expire after 7 days. They are named `truto-partner-demo`: clicking **Create MCP servers** again replaces them, and **Delete MCP servers** removes them. Servers you made yourself are left alone.

An MCP server's URL works like a password: anyone who has it can read that app's data until the server expires or you delete it.

## What the Free plan allows

The demo uses two connections, a few dozen API calls each time you open **Customers**, and one MCP server per account. As of December 2026, the Free plan includes 25 connections, 25,000 API calls a month and up to 3 MCP servers per connected account. These numbers can change: see [Truto pricing](https://truto.one/pricing) for today's.

## If something goes wrong

| What you see | What to do |
|---|---|
| `TRUTO_API_TOKEN is not set` | Copy `.env.example` to `.env` and paste your token into it. |
| `Truto answered 401` | The API token is wrong or deleted. Make a new one under **Settings → API tokens**. |
| An app is missing from **Connect apps** after connecting | Reload the page. If it is still missing, check that the API token and the integrations are in the same environment. |
| `This integration is not yet AI-ready` | The app has no tools an agent can use yet. Contact support@truto.one. |
| `Maximum of 3 tokens allowed per integrated account` | The account already has as many MCP servers as your plan allows. Delete one under **Integrated Accounts → the account → MCP Servers**, then try again. |
| Webhooks answer `401` | `TRUTO_WEBHOOK_SECRET` in `.env` is not the secret of the webhook that sends them. |
| QuickBooks says the redirect URI is invalid | Add `https://api.truto.one/connect/quickbooks/callback` to your Intuit app's development keys and click **Save**. |

## Make this for yourself

[`SETUP.md`](SETUP.md) is a prompt that rebuilds this app on your own Truto account: every page, every Truto call, the errors to handle and a checklist to finish on. Paste it into your coding agent (Claude Code, Cursor or another) in an empty folder, with your Truto API key ready. The agent asks for your company name and a tenant id, and has you paste your API key into `.env` yourself, then builds and tests the app step by step.

In the app, click **Make this for yourself** in the header. The page shows the prompt, with **Copy prompt** and **Download SETUP.md**.

The prompt holds no token, MCP URL, account id or customer data: a test fails if it does, and another fails when the app makes a Truto call the prompt does not name.

## Use it for a client project

- Run it in the client's own Truto team. See the [Truto docs](https://truto.one/docs/).
- Change the app names and field readers in [`src/integrations.mjs`](src/integrations.mjs) to the client's apps.
- Set the client's own OAuth apps before go-live, so its name shows on each consent screen.

## Next steps

- **Unified APIs.** The Proxy API returns each app's own data shape, so the **Customers** page reads HubSpot and QuickBooks fields. Truto's unified CRM and accounting APIs (`GET /unified/crm/contacts`, `GET /unified/accounting/invoices`) return one shape for every CRM and every accounting app, so the same page would work for any of them. They are part of the Pro add-on, and every new team gets a 30-day trial. ([Pricing](https://truto.one/pricing))
- **More apps.** Add any other app from the Catalog as a button on **Connect apps**, and give it its own MCP server the same way.

## The code

- [`src/server.mjs`](src/server.mjs): the pages, the link token, the MCP servers and the webhook endpoint (Hono).
- [`public/connect.js`](public/connect.js): the browser script that opens Truto Link. [`public/setup.js`](public/setup.js) copies the prompt on **Make this for yourself**.
- [`src/truto.mjs`](src/truto.mjs): a small client for the Truto API.
- [`test/`](test): tests against a stand-in for the Truto API that refuses what the real API refuses. Run them with `npm test`.

## License

MIT. See [LICENSE](../LICENSE).
