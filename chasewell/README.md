# Chasewell: an AI collections assistant built on Truto

Chasewell answers one question for a small business: **who owes us money, how late are they, and who do we chase first?**

It reads contacts from HubSpot and invoices from QuickBooks Online, joins them by email, ranks the customers to chase, writes a polite reminder email, and records each reminder as a note on the HubSpot contact. An AI agent in Claude Code or Cursor can then answer questions about the same data through read-only MCP servers.

The demo business is **Northwind Dental**, a dental practice. There is no sign-in: one demo user maps to one Truto tenant, `northwind-dental`.

Your code does not store a token, refresh a token or page through an app's API. Truto does that. Chasewell runs on Truto's **Free plan**: it uses only the Proxy API and per-account MCP servers.

![Overview](docs/screenshots/desktop-overview.png)

## What you build

| Screen | What it does | Truto part it uses |
|---|---|---|
| **Overview** | Total outstanding, the overdue total and the number of customers who owe money. An ageing chart (not yet due, 1–30, 31–60 and 60+ days overdue) and the 5 customers to chase first. | Proxy API (reads) |
| **Collections** | Every customer who owes money, with search and sorting. Click a row to see the HubSpot contact, each open QuickBooks invoice and the reminder history. | Proxy API (reads) |
| **Reminder** (in the side panel) | A reminder email made from the open invoices. Its tone gets firmer with age: friendly, then firm, then final. **Copy** puts it on the clipboard. **Mark as reminded** writes a note on the HubSpot contact. | Proxy API (one write) |
| **AI agent** | Creates one read-only MCP server for each connected app and shows the setup for Claude Code and Cursor, with questions to ask. | Per-account MCP servers |
| **Connections** | Connects HubSpot and QuickBooks, shows each one's status, and shows a banner when one needs reconnecting. | Truto Link (`@truto/truto-link-sdk`), webhooks |

| Collections and the side panel | AI agent |
|---|---|
| ![Collections](docs/screenshots/desktop-panel.png) | ![AI agent](docs/screenshots/desktop-agent-created.png) |

| On a phone | |
|---|---|
| ![Overview on a phone](docs/screenshots/phone-overview.png) | ![Side panel on a phone](docs/screenshots/phone-panel.png) |

## Try it in 1 minute, with sample data

You need only [Node.js](https://nodejs.org/en/download) 22.12 or later. No Truto team or app account is needed.

```bash
git clone https://github.com/trutohq/truto-sample-apps.git
cd truto-sample-apps/chasewell
npm install
npm run demo           # http://127.0.0.1:3000
```

`npm run demo` starts a stand-in for the Truto API (the one the tests use) with Northwind Dental's sample contacts, customers, invoices and notes. Every screen works, and **Mark as reminded** writes to the stand-in. The **Connect** buttons open Truto's real connection window, so they do not work in the demo. For that, run it against your own Truto team, below.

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

   HubSpot uses Truto's own HubSpot app, so it needs nothing more. See [HubSpot access for notes](#hubspot-access-for-notes) below.
3. Create an API token in **Settings → API tokens**, in the same environment. ([Creating API tokens](https://truto.one/docs/guides/api-tokens/creating-api-tokens))
4. In a terminal of its own, start your tunnel to port 3000, for example `cloudflared tunnel --url http://127.0.0.1:3000`, and keep it running while you use the app. Create a webhook to `https://<your-tunnel>/webhooks/truto` for the `integrated_account` events, turn on its **Active** switch (it is off by default, and no events arrive without it), and copy its signing secret. A quick tunnel gets a new address each time it starts: when it does, change the webhook's URL to the new one. ([Creating a webhook](https://truto.one/docs/guides/webhooks/creating-a-webhook-through-ui))

## 2. Run the app

```bash
cd truto-sample-apps/chasewell
cp .env.example .env   # set TRUTO_API_TOKEN and TRUTO_WEBHOOK_SECRET
npm install
npm run dev            # http://127.0.0.1:3000
```

`npm run dev` runs the app server (Hono) and the page server (Vite) together. To run it the way you would deploy it, build the pages once and serve them from the app server:

```bash
npm run build
npm start              # http://127.0.0.1:3000
```

`.env` and the build output (`dist/`) are in `.gitignore`, so your token never goes into git.

## 3. Try it

1. Open `http://127.0.0.1:3000`, then open **Connections**.
2. Click **Connect** on HubSpot and allow access. Then click **Connect** on QuickBooks, choose **Sandbox**, and pick your sandbox company.
3. Open **Overview**. You see what Northwind Dental is owed, the ageing chart and the 5 customers to chase first.
4. Open **Collections** and click a customer. If none show, add a HubSpot contact with the email of a sandbox customer that has an open invoice.
5. In the side panel, read the reminder, click **Copy**, then click **Mark as reminded**. The panel's history and the table's **Last reminder** column show the new note, and the note is on the contact in HubSpot.
6. Open **AI agent** and click **Create MCP servers**. Copy the commands into Claude Code, or the JSON into Cursor. Each URL is shown once.
7. Ask the agent: "Who should I chase first this week?"

## How it works

```
Browser ── /api/... ──> App server ── API token ──> api.truto.one ──> HubSpot, QuickBooks
   │                        ▲                            │
   │                        └──── signed webhooks ───────┘
   └── link token ──> Truto Link ──> HubSpot, QuickBooks

AI agent ── MCP (one read-only server per connected account) ──> api.truto.one
```

- The browser calls only the app's own `/api/...` routes. The API token stays on the server.
- The server creates link tokens (`POST /link-token`) for the tenant `northwind-dental` (set `DEMO_TENANT_ID` in `.env` to change it). A reconnect sends the account's id instead, so the same account is reconnected.

### Reading the data

- **HubSpot:** `GET /proxy/contacts` with `properties=email,firstname,lastname,company,phone,jobtitle` and `associations=notes`. HubSpot leaves out properties unless asked, and the `notes` association gives each contact's note ids ([`server/hubspot.mjs`](server/hubspot.mjs)).
- **QuickBooks:** `GET /proxy/customers` and `GET /proxy/invoices` ([`server/quickbooks.mjs`](server/quickbooks.mjs)). An invoice is open while its `Balance` is more than 0.
- Each list follows `next_cursor` until it is empty, and stops at **1,000 records** per list, so a large account cannot run the page for minutes. When a list reaches it, Overview and Collections say "Showing the first 1,000 …", because the totals may then miss some. Paid invoices count toward the 1,000 too. Change `MAX_RECORDS` in [`server/hubspot.mjs`](server/hubspot.mjs) for more.
- If an app rate-limits a call, Truto passes the `429` on. The app waits as long as `Retry-After` says, then tries again ([`server/truto.mjs`](server/truto.mjs)). Truto keeps every answer under its `Idempotency-Key` for 24 hours, a `429` included, so each retry of the note write sends its own key (`<key>-retry1`, `<key>-retry2`).

### Joining customers to contacts

- A QuickBooks customer matches the HubSpot contact with the same email. Case does not matter.
- If more than one QuickBooks customer has the same email, Chasewell cannot tell which one the contact is. It leaves those customers out, and Overview and Collections name the ones who owe money, with the reason. Give each customer its own email in QuickBooks to bring them back.
- A customer who owes money but has no HubSpot contact still shows, marked **Not in HubSpot**. You can copy their reminder, but not mark it as sent, because there is no contact to write the note on.
- The join is in [`server/collections.mjs`](server/collections.mjs), with the ageing buckets and the "chase first" order: the customers with the most overdue money first, where older money counts for more.

### Reminder notes

- **Mark as reminded** writes one HubSpot note with `POST /proxy/notes`. The body is HubSpot's own: `properties.hs_note_body` (for example "Payment reminder sent on 11 Dec 2026 for invoice #1015 (954.75)"), `properties.hs_timestamp`, and `associations` to the contact (association type `202`, note to contact).
- The server sends an `Idempotency-Key` header, which it builds from the contact, the UTC date, and each open invoice with its balance. A double click or a second browser tab on the same day sends the same key, so Truto writes one note, not two. Truto also keeps an error under its key for 24 hours, so once a write has failed (for example before you reconnect HubSpot), the server adds a counter to the key (`-r1`, `-r2`) and the next click can succeed. The server keeps that counter in memory only: if it restarts after a failed write, the first click after the restart gets the old error again, and the click after it succeeds. The button is also off while the note is being written, and after the customer was reminded today.
- To show reminders, Chasewell reads the **5 newest notes of each contact who owes money** (`GET /proxy/notes/{id}`), from the note ids on the contact, and keeps the ones that start with "Payment reminder sent on". It does not list every note in your HubSpot account, so the newest reminder shows however many notes the account has.
- If the write fails, the side panel says why, and nothing changes in the table.

### HubSpot access for notes

Writing a note on a contact needs HubSpot's `crm.objects.contacts.write` access. Truto's own HubSpot app asks for it as an optional permission, so HubSpot may connect without it. If it is missing, **Mark as reminded** says "HubSpot did not allow Chasewell to add notes". To fix it:

1. Click **Reconnect HubSpot** in the error message. It opens the connection window for the same HubSpot account.
2. On HubSpot's consent screen, approve all the access it asks for, including contacts write access.
3. Click **Mark as reminded** again.

If your HubSpot account still refuses, an admin of the HubSpot account must connect it.

If Truto's HubSpot notes resource ever drops the `associations` part of the body, the note is written but not linked to the contact, so it does not show in Chasewell. The fallback is a second call after the create, which links the note to the contact with HubSpot's associations API (`PUT /crm/v4/objects/notes/{noteId}/associations/default/contacts/{contactId}`), sent through Truto's Proxy API or a custom method. Reading is not affected: Chasewell already reads note ids from the contact, not from the note. Chasewell's tests check that the body it sends is the one [HubSpot's notes API](https://developers.hubspot.com/docs/api-reference/crm-notes-v3/guide) documents.

### Webhooks and MCP servers

- The webhook endpoint checks `X-Truto-Signature` on the raw body, drops repeated deliveries, and keeps each account's status: `integrated_account:active` and `reactivated` make it **Active**, `authentication_error` makes it **Needs reconnect** ([`server/webhooks.mjs`](server/webhooks.mjs)). **Connections** also reads the accounts from Truto, so it works before your webhook is set up.
- The MCP servers are read-only (`"methods": ["read"]`) and expire after 7 days. They are named `chasewell`: clicking **Create MCP servers** again replaces them, and **Delete** removes them. Servers you made yourself are left alone ([`server/mcp.mjs`](server/mcp.mjs)).
- Only the **Mark as reminded** button writes. The AI agent cannot change anything in HubSpot or QuickBooks.

An MCP server's URL works like a password: anyone who has it can read that app's data until the server expires or you delete it. Chasewell shows it once and does not save it.

## What the Free plan allows

Chasewell uses two connections, a few dozen API calls each time you open a page (one more call for each customer's notes), and one MCP server per account. As of December 2026, the Free plan includes 25 connections, 25,000 API calls a month and up to 3 MCP servers per connected account. These numbers can change: see [Truto pricing](https://truto.one/pricing) for today's.

## If something goes wrong

| What you see | What to do |
|---|---|
| `TRUTO_API_TOKEN is not set` | Copy `.env.example` to `.env` and paste your token into it. |
| `Truto answered 401` | The API token is wrong or deleted. Make a new one under **Settings → API tokens**. |
| An app is missing from **Connections** after connecting | Reload the page. If it is still missing, check that the API token and the integrations are in the same environment. |
| "HubSpot did not allow Chasewell to add notes" | Reconnect HubSpot and approve all the access it asks for. See [HubSpot access for notes](#hubspot-access-for-notes). |
| A customer is named under "Left out" | Two or more QuickBooks customers share that email. Give each its own email. |
| No one shows in **Collections** | No QuickBooks invoice has a balance. Create an open invoice in your sandbox company. |
| `This integration is not yet AI-ready` | The app has no tools an agent can use yet. Contact support@truto.one. |
| `Maximum of 3 tokens allowed per integrated account` | The account already has as many MCP servers as your plan allows. Delete one under **Integrated Accounts → the account → MCP Servers**, then try again. |
| Webhooks answer `401` | `TRUTO_WEBHOOK_SECRET` in `.env` is not the secret of the webhook that sends them. |
| QuickBooks says the redirect URI is invalid | Add `https://api.truto.one/connect/quickbooks/callback` to your Intuit app's development keys and click **Save**. |

## Use it for a client project

- Run it in the client's own Truto team. See the [Truto docs](https://truto.one/docs/).
- Set `BUSINESS_NAME` in `.env` to the client's name. It shows in the app and in the reminder emails.
- Change the reminder text in [`shared/reminder.mjs`](shared/reminder.mjs) and the ageing rules in [`shared/ageing.mjs`](shared/ageing.mjs).
- Set the client's own OAuth apps before go-live, so its name shows on each consent screen.

## Next steps

- **Unified APIs.** The Proxy API returns each app's own data shape, so Chasewell reads HubSpot and QuickBooks fields. Truto's unified CRM and accounting APIs (`GET /unified/crm/contacts`, `GET /unified/accounting/invoices`) return one shape for every CRM and every accounting app, so the same screens would work with Salesforce, Xero and others. They are part of the Pro add-on, and every new team gets a 30-day trial. ([Pricing](https://truto.one/pricing))
- **Send the email.** Chasewell copies the reminder for you to send. Connect Gmail or Outlook through Truto to send it from the app.

## The code

- [`server/`](server): the app server (Hono). [`app.mjs`](server/app.mjs) has the routes; [`truto.mjs`](server/truto.mjs), [`hubspot.mjs`](server/hubspot.mjs), [`quickbooks.mjs`](server/quickbooks.mjs), [`collections.mjs`](server/collections.mjs), [`mcp.mjs`](server/mcp.mjs) and [`webhooks.mjs`](server/webhooks.mjs) hold the Truto calls, one small file each.
- [`shared/`](shared): the ageing buckets, money and date formats, and the reminder text, used by the server and the pages.
- [`src/`](src): the pages (React, Vite, Tailwind, shadcn/ui and Watermelon UI components, Motion, Recharts).
- [`test/`](test): tests against a stand-in for the Truto API that refuses what the real API refuses, with Northwind Dental's sample data. Run them with `npm test`.

## License

MIT. See [LICENSE](../LICENSE).
