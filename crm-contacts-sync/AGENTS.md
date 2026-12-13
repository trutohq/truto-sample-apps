# AGENTS.md: crm-contacts-sync

A Node.js example that syncs a customer's CRM contacts into a local store through Truto's unified CRM API, and creates contacts back. Copy its patterns when you build a CRM import into an app.

## Run and test

- Node.js 22.12 or later. No dependencies, so no install step.
- `npm run demo`: runs everything against `stand-in/truto.mjs`, a local stand-in for api.truto.one on 127.0.0.1. Needs no token.
- `npm test`: Node's test runner, against the stand-in. Run it after every change.
- `npm start`: calls the real api.truto.one with `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` from `.env`.

## How the Truto API works here

- Base URL `https://api.truto.one`, header `Authorization: Bearer <API token>`.
- Every unified call needs `?integrated_account_id=<id>`, or Truto answers 400.
- A list answers `{ result, next_cursor, prev_cursor, result_count }`. Keep calling with `next_cursor` until it is null. Do not build cursors yourself.
- Create answers the new record itself, not wrapped in `result`.
- 429 means slow down: wait for `Retry-After`. `src/truto.mjs` retries twice.
- Plan: unified APIs need the Pro add-on (30-day trial on the Free plan). Without it, Truto answers 402 with `truto_error_code: "unified_add_on_required"`. Keep `nextStep()` in `src/truto.mjs`, which turns that into a plain next step. The Proxy API works on every plan.
- Docs for agents: https://truto.one/docs/llms.txt. Contacts reference: https://truto.one/docs/api-reference/unified-crm-api/contacts/list

## Rules for changes

- Keep it dependency-free and plain JavaScript (ES modules), so it runs with `node` alone.
- When you add a Truto call, add it to the stand-in too, with the refusals the real API makes, and a test for each refusal. A stand-in that accepts what Truto refuses hides bugs.
- Never commit `.env`, tokens or real customer data. Sample data uses example.com addresses.
- The stand-in listens on 127.0.0.1 only.
