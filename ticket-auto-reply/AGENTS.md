# AGENTS.md: ticket-auto-reply

A Node.js example that drafts a reply to each open ticket in a customer's help desk through Truto's unified ticketing API, and posts it as a comment only with `--send`. Copy its patterns when you build a support agent.

## Run and test

- Node.js 22.12 or later. No dependencies, so no install step.
- `npm run demo`: runs everything against `stand-in/truto.mjs`, a local stand-in for api.truto.one on 127.0.0.1. Needs no token.
- `npm test`: Node's test runner, against the stand-in. Run it after every change.
- `npm start`: calls the real api.truto.one with `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` from `.env`. It sends nothing without `--send`.

## How the Truto API works here

- Base URL `https://api.truto.one`, header `Authorization: Bearer <API token>`.
- Every unified call needs `?integrated_account_id=<id>`, or Truto answers 400.
- A list answers `{ result, next_cursor, prev_cursor, result_count }`. Keep calling with `next_cursor` until it is null.
- `status=open` filters tickets only on help desks whose unified mapping maps it; elsewhere Truto answers every ticket. So the code also keeps only tickets whose `status.name` is `open` or `active` (any case), and prints how many it skipped and their status names. A help desk whose mapping gives no unified status name (open or active) gets no replies until its mapping sets one: HubSpot gives no status name, and Jira Service Management and Salesforce give their own, such as "New", which the script skips. Never post on a ticket without that check. A comment needs `ticket.id` and `body` (Markdown) or `html_body`. Help desks name internal notes differently, so a note sends both `is_private` and `is_internal`.
- 429 means slow down: wait for `Retry-After`. `src/truto.mjs` retries twice.
- Plan: unified APIs need the Pro add-on (30-day trial on the Free plan). Without it, Truto answers 402 with `truto_error_code: "unified_add_on_required"`. Keep `nextStep()` in `src/truto.mjs`, which turns that into a plain next step.
- Docs for agents: https://truto.one/docs/llms.txt

## Rules for changes

- `draftReply()` is the one place for a language model. Keep posting behind `--send`, and keep the replied-ticket list, so a rerun never answers twice.
- Keep it dependency-free and plain JavaScript (ES modules). A model SDK is the one dependency worth adding, in your own copy.
- When you add a Truto call, add it to the stand-in too, with the refusals the real API makes, and a test for each refusal.
- Never commit `.env`, tokens or real tickets. Sample data uses made-up names.
