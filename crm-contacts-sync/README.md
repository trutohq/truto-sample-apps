# CRM contacts sync with Truto (Node.js)

Sync your customers' CRM contacts into your app, and create contacts back, with one piece of code for HubSpot, Salesforce, Pipedrive, Zoho CRM and every other CRM in [Truto's unified CRM API](https://truto.one/docs/api-reference/unified-crm-api/contacts/list). Use it as a starting point when your product needs "import my contacts from my CRM". Coding agents: read [AGENTS.md](./AGENTS.md) first.

## Try it in one minute

Needs Node.js 22.12 or later. No Truto account, no token and no install step: the demo starts a local stand-in for the Truto API with sample contacts.

```bash
npm run demo
```

The demo syncs 3 sample contacts, creates a fourth, syncs again, and shows the message you get on a plan without the unified APIs.

## Run it on a real CRM

1. Sign up at [app.truto.one](https://app.truto.one), install a CRM integration (for example HubSpot) and connect a test account. [Getting started](https://truto.one/docs/getting-started) shows each step.
2. Create an API token in the dashboard, under Settings → API tokens.
3. Copy `.env.example` to `.env` and fill in `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` (the connected account's id).
4. Run it:

```bash
npm start                                          # sync every contact into .data/contacts.json
npm start -- --create "Ada Park" ada@example.com   # create one contact, then sync
```

### Plan

The unified CRM API is part of Truto's Pro add-on. A new team gets a 30-day trial of it on the Free plan. Without it, Truto answers `402` with `truto_error_code: "unified_add_on_required"`, and this example says what to do next. To stay on the Free plan, call the CRM through the [Proxy API](https://truto.one/docs/guides/integrated-accounts/making-api-calls) instead: the paging and error handling here stay the same, but the fields are the CRM's own.

## What it shows

| Step | Truto call |
| --- | --- |
| Read every contact, page by page | `GET /unified/crm/contacts?integrated_account_id=…&limit=100`, following `next_cursor` |
| Create a contact | `POST /unified/crm/contacts?integrated_account_id=…` with `first_name`, `last_name`, `email_addresses` |
| Slow down when asked | On `429`, wait as long as `Retry-After` says, then retry |
| Explain plan errors | `402 unified_add_on_required` becomes one sentence with the next step |

The sync upserts by contact id into a JSON file, so a second run changes nothing. Swap `readStore` and the write in `src/sync.mjs` for your own database.

## Files

- `src/truto.mjs`: a small Truto API client (token, paging, retry, errors).
- `src/sync.mjs`: the sync and the create.
- `stand-in/truto.mjs`: the local stand-in for the Truto API used by the demo and the tests. It refuses what the real API refuses.
- `test/`: `npm test` runs the tests with Node's own test runner.

## Learn more

- [Unified CRM API: list contacts](https://truto.one/docs/api-reference/unified-crm-api/contacts/list) and [create a contact](https://truto.one/docs/api-reference/unified-crm-api/contacts/create)
- [Truto docs for agents](https://truto.one/docs/llms.txt)
