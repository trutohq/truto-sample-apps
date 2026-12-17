# AGENTS.md: truto-sample-apps

Sample apps that call the Truto API (https://api.truto.one). Each folder is a separate project with its own `package.json` and README. Read the sample's own AGENTS.md before you change it, where it has one (`partner-demo/`, `chasewell/` and `ai-data-analyst/` have none: read their README, and `chasewell/SETUP.md`).

## Pick a sample

- Sync records from a customer's CRM: `crm-contacts-sync/` (unified CRM API).
- Answer support tickets with an AI agent: `ticket-auto-reply/` (unified ticketing API).
- Give an AI agent access to a customer's app over MCP: `customer-mcp-server/`.
- A full web app with Truto's connect flow, the Proxy API and MCP: `partner-demo/` and `chasewell/`.
- Answer questions about a customer's HubSpot, Stripe and Zendesk data with Claude (Proxy API, read-only): `ai-data-analyst/`.

`demo-crm-hr/` is not a sample app: it is a fake CRM and HR API with made-up data, plus the Truto integration files that connect it to Truto. Read its AGENTS.md before you change it.

## Run and test

Use Node.js 22.12 or later. In a sample's folder:

- `npm install` (only where the sample has dependencies), then `npm test`.
- `npm run demo` where the sample has it: runs with sample data against a local stand-in for the Truto API on 127.0.0.1. No token needed.
- With a real account, copy `.env.example` to `.env` and fill in `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID`.

## Truto in short

- Bearer API token from the dashboard (Settings → API tokens). Unified and Proxy calls need `?integrated_account_id=`.
- Lists answer `{ result, next_cursor }`; follow `next_cursor` until it is null.
- Unified APIs need the Pro add-on (30-day trial on the Free plan); without it Truto answers 402 `unified_add_on_required`. The Proxy API and MCP servers work on the Free plan.
- Docs for agents: https://truto.one/docs/llms.txt. Docs MCP server: https://docs-mcp.truto.one/mcp

## Rules for changes

- Keep each sample self-contained: no imports across sample folders, so each can become its own repository.
- Each stand-in for the Truto API refuses what the real API refuses, with a test for each refusal. Add both when you add a call.
- Never commit `.env`, API tokens, MCP URLs or real customer data.
- Add a new sample to the table in README.md. A folder that is not an app calling Truto (such as `demo-crm-hr/`) goes in the second table.
