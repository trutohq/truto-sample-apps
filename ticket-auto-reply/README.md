# Ticket auto-reply with Truto (Node.js)

Draft a first reply to every open ticket in your customers' help desk, with one piece of code for Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front and the other help desks in [Truto's unified ticketing API](https://truto.one/docs/api-reference/unified-ticketing-api/tickets/list) that give a unified status name (open or active). Use it as a starting point for an AI support agent: it marks the one place to plug in a language model. Coding agents: read [AGENTS.md](./AGENTS.md) first.

## Try it in one minute

Needs Node.js 22.12 or later. No Truto account, no token and no install step: the demo starts a local stand-in for the Truto API with sample tickets.

```bash
npm run demo
```

The demo drafts replies to 2 open sample tickets, posts them, shows that a second run skips answered tickets, and shows the message you get on a plan without the unified APIs.

## Run it on a real help desk

1. Sign up at [app.truto.one](https://app.truto.one), install a help desk integration (for example Zendesk) and connect a test account. [Getting started](https://truto.one/docs/getting-started) shows each step.
2. Create an API token in the dashboard, under Settings → API tokens.
3. Copy `.env.example` to `.env` and fill in `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` (the connected account's id).
4. Run it:

```bash
npm start                              # print a draft for each open ticket; sends nothing
npm start -- --send                    # post each draft as a reply the customer sees
npm start -- --send --internal         # post them as internal notes instead
```

Try `--send` on a test help desk first: a public reply reaches the customer. The script keeps the ids of answered tickets in `.data/replied.json` and never answers a ticket twice.

### Plan

The unified ticketing API is part of Truto's Pro add-on. A new team gets a 30-day trial of it on the Free plan. Without it, Truto answers `402` with `truto_error_code: "unified_add_on_required"`, and this example says what to do next. To stay on the Free plan, call the help desk through the [Proxy API](https://truto.one/docs/guides/integrated-accounts/making-api-calls) instead.

## Plug in a language model

`draftReply(ticket)` in `src/reply.mjs` returns the reply text. It uses a template, so the example runs with no model and no key. Replace its body with a call to your model (the ticket's `name` and `description` are the customer's words) and return the text. Keep a person in the loop: nothing is posted without `--send`.

## What it shows

| Step | Truto call |
| --- | --- |
| Read open tickets, page by page | `GET /unified/ticketing/tickets?integrated_account_id=…&status=open`, following `next_cursor`, then keep only tickets whose `status.name` is `open` or `active`, in any case (not every help desk applies the filter) |
| Post a reply or an internal note | `POST /unified/ticketing/comments?integrated_account_id=…` with `ticket.id` and `body` (plus `is_private` and `is_internal` for a note) |
| Slow down when asked | On `429`, wait as long as `Retry-After` says, then retry |
| Explain plan errors | `402 unified_add_on_required` becomes one sentence with the next step |

## Files

- `src/truto.mjs`: a small Truto API client (token, paging, retry, errors).
- `src/reply.mjs`: list open tickets, draft, post.
- `stand-in/truto.mjs`: the local stand-in for the Truto API used by the demo and the tests. It refuses what the real API refuses.
- `test/`: `npm test` runs the tests with Node's own test runner.

## Learn more

- [Unified ticketing API: list tickets](https://truto.one/docs/api-reference/unified-ticketing-api/tickets/list) and [create a comment](https://truto.one/docs/api-reference/unified-ticketing-api/comments/create)
- [Truto docs for agents](https://truto.one/docs/llms.txt)

## Help desks with no unified status name

The script replies only on a ticket whose unified `status.name` is `open` or `active`. A help desk whose mapping gives no unified status name (open or active) gets no replies until its mapping sets one. Today that is HubSpot, which gives no status name, and Jira Service Management and Salesforce, which give their own status names, such as "New", which the script skips. The script then prints how many tickets it skipped and their status names.
