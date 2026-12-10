# Truto partner demo

A sample client project on [Truto](https://truto.one), for agencies that build integrations for their clients.

A made-up client, Northwind Dental, uses a CRM (HubSpot) and an accounting app (QuickBooks Online). In this demo you:

1. connect both apps for the client, under one Truto **tenant**;
2. read their data through Truto's **Proxy API**;
3. give an AI agent both accounts through each account's **MCP server**, read-only.

Everything here works on Truto's **Free plan** with free HubSpot and Intuit developer accounts, for as long as you like. You need nothing but Node.js: the scripts have no dependencies.

```
Your Truto team (the agency)
└── Tenant "northwind-dental" (the client)
    ├── HubSpot account     ──► Proxy API: /proxy/contacts, /proxy/companies
    │                       ──► MCP server (read-only) ──┐
    └── QuickBooks account  ──► Proxy API: /proxy/customers, /proxy/invoices
                            ──► MCP server (read-only) ──┴──► Claude, Cursor or any MCP client
```

## What you need

- A Truto account. The Free plan is enough: [sign up](https://app.truto.one).
- A HubSpot account. The free HubSpot CRM is enough.
- An [Intuit developer account](https://developer.intuit.com/) (free). It comes with a QuickBooks **sandbox company** full of sample data.
- Node.js 20.6 or later.

## 1. Get the code and your API token

```bash
git clone https://github.com/trutohq/truto-sample-apps.git
cd truto-sample-apps/partner-demo
cp .env.example .env
```

In the Truto dashboard, open **Settings → API tokens**, create a token, and paste it into `.env` as `TRUTO_API_TOKEN`. The token belongs to one environment, and everything below happens in that environment. `.env` is in `.gitignore`, so it never goes into git.

## 2. Install the two integrations

In the Truto dashboard, open **Integrations → Available integrations** and install **HubSpot** and **QuickBooks**.

HubSpot connects through Truto's own HubSpot app, so it needs nothing more.

For QuickBooks, use your own free Intuit app. On the Free plan, connections through Truto's own QuickBooks app are only for a trial period; your own app has no such limit.

1. In the [Intuit developer portal](https://developer.intuit.com/), create an app with the **Accounting** scope (`com.intuit.quickbooks.accounting`).
2. Under its development keys, add the redirect URI `https://api.truto.one/connect/quickbooks/callback`.
3. Copy the app's **Client ID** and **Client Secret** into the installed QuickBooks integration in Truto, as in [Overriding OAuth credentials](https://truto.one/docs/guides/integrations/overriding-oauth-credentials).

More detail: the [HubSpot](https://truto.one/docs/integration-guides/hubspot) and [QuickBooks](https://truto.one/docs/integration-guides/quickbooks) guides.

## 3. Connect the client's apps

```bash
npm run connect
```

This prints a connect link for the tenant `northwind-dental` (change `TENANT_ID` in `.env` for your own client). In a real project you send this link to your client, and they connect their own apps. For the demo, open it yourself:

1. Pick **HubSpot**, sign in, and allow access.
2. Run `npm run connect` again for a new link (each link connects one account). Pick **QuickBooks**, choose **Sandbox** as the environment, sign in with your Intuit developer account, and pick the sandbox company.

Check that both are there:

```bash
npm run accounts
```

```
Accounts of tenant "northwind-dental":

  HubSpot        active           1ba1f401-…
  QuickBooks     active           2ca2f402-…
```

## 4. Read the data through the Proxy API

```bash
npm run proxy
```

For each account, the script asks Truto what the account supports (`GET /integrated-account/{id}/capabilities`), then reads the first records of a few resources: contacts and companies from HubSpot, customers and invoices from QuickBooks. Each call is `GET /proxy/{resource}?integrated_account_id=…`, and the data comes back as the app sends it. See [`scripts/proxy-demo.mjs`](scripts/proxy-demo.mjs).

## 5. Give an AI agent both accounts

```bash
npm run mcp
```

This makes one **read-only** MCP server per account (`POST /integrated-account/{id}/mcp` with `methods: ["read"]`). Each server ends after 30 days. The script:

- saves the servers' URLs to `.mcp-servers.json`, which only you can read and which git ignores;
- prints the setup for Claude Code, Cursor and Claude Desktop.

An MCP server's URL is its password: anyone who has it can read that account's data until the server ends or you delete it.

You can run the step again at any time. It first deletes the servers it made before, so they don't pile up against your plan's limit.

See the tools the agent will get:

```bash
npm run mcp:check
```

Then add the servers to your agent. For Claude Code, paste the `claude mcp add …` lines the script printed. Then try:

- "List my HubSpot contacts and my QuickBooks customers, and match them by email or name."
- "Which QuickBooks customers have unpaid invoices? Show the HubSpot contact for each."
- "Summarise this client's five largest open invoices."

The agent sees only these two accounts, and can only read.

## 6. Clean up

```bash
npm run cleanup
```

This deletes the MCP servers the demo made, even if `.mcp-servers.json` is gone (it finds them by their name, `truto-partner-demo`). The connected accounts stay. To remove them too, delete them under **Integrated Accounts** in the dashboard.

## What the Free plan allows

The demo uses two connections, a few dozen API calls a run, and one MCP server per account, well inside the Free plan. As of December 2026, Free includes 25 connections, 25,000 API calls a month, and up to 3 MCP servers per account. These numbers can change: see [Truto pricing](https://truto.one/pricing) for today's.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `TRUTO_API_TOKEN is not set` | Copy `.env.example` to `.env` and paste your token into it. |
| `Truto answered 401` | The token is wrong or deleted. Make a new one under **Settings → API tokens**. |
| `No accounts yet for tenant …` | Run `npm run connect`, open the link, and connect an app. Check that `TENANT_ID` matches. |
| `This integration is not yet AI-ready` | The app has no tools an agent can use yet. Contact support@truto.one. |
| `Maximum of 3 tokens allowed per integrated account` | The account already has as many MCP servers as your plan allows. Delete one under **Integrated Accounts → the account → MCP Servers**, then run `npm run mcp` again. |
| QuickBooks says the redirect URI is invalid | Add `https://api.truto.one/connect/quickbooks/callback` to your Intuit app's development keys. |

## Next steps

- **Unified APIs.** The Proxy API returns each app's own data shape. Truto's [Unified APIs](https://truto.one/docs/guides/integrated-accounts/making-api-calls) return one shape for every CRM or every accounting app, so the same code works whichever app a client uses. They are part of the Pro add-on.
- **Your client's own apps.** Connect any other CRM or accounting app the same way: the scripts read each account's capabilities, so they work with other apps too.
- **Embed the connect flow** in your own product with the [Truto Link SDK](https://truto.one/docs), instead of sending links.

## How the code is laid out

- [`src/truto.mjs`](src/truto.mjs): a small client for the Truto API (Bearer token, JSON, paging, errors).
- [`scripts/`](scripts): one script per step above.
- [`test/`](test): tests against a stand-in for the Truto API that refuses what the real API refuses. Run them with `npm test`.

## License

MIT. See [LICENSE](../LICENSE).
