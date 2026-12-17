# AI support agent

An AI support agent for Zendesk and Intercom. Connect one help desk or both with [Truto](https://truto.one), and the app:

- reads your open tickets and your published help center articles;
- has Claude draft a reply to each ticket from the articles that fit it best, and shows which articles it used and how sure it is;
- marks a ticket "Needs a human" when Claude isn't sure, the customer sounds angry, or no article answers the question;
- posts only when you press Approve and post, as an internal note unless you choose a public reply. You can edit the draft first, or hand the ticket to a human.

It never replies by itself. It uses Truto's Proxy API only, so it runs on Truto's Free plan. The pages talk only to the app's own server, and only the server holds your Truto API token and your Anthropic API key. The pages are plain on purpose: the plumbing is done, the design is yours.

## Try it with sample data

Node.js 22.12 or later:

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A stand-in for Truto serves a made-up company's Zendesk (54 open tickets, 24 articles) and Intercom (30 open conversations, 16 articles). No account, token or AI key is needed: a canned drafter stands in for Claude. In the demo, Approve and post marks the ticket posted and sends nothing. On the Connections page, Disconnect removes a sample help desk and Connect puts it back.

## Use your own accounts

1. In the [Truto dashboard](https://app.truto.one), install the Zendesk and Intercom integrations (or one of them), and make an API token (Settings → API tokens).
2. Copy `.env.example` to `.env`. Paste the token into `TRUTO_API_TOKEN`, and an Anthropic API key into `ANTHROPIC_API_KEY`. Never commit `.env`.
3. `npm run dev`, open http://127.0.0.1:3000, and connect each help desk on the Connections page (Truto Link opens).
4. Press Refresh to read your tickets again. Claude drafts the newest 50 in the background, 3 at a time; it drafts an older ticket when you open it.

Without `ANTHROPIC_API_KEY`, the tickets still load, and each draft says the key is missing. For a built copy: `npm run build`, then `npm start`.

**The link token.** To open Truto Link, the page asks the app's server for a link token, which the server makes with your API token. The link token is short-lived. The page passes it straight to Truto Link, and never shows it, keeps it (no local storage, no cookie, no address bar) or logs it. The server doesn't log it either. Tests check all of this.

## How it reads and posts

| Help desk | What | Truto Proxy call |
| --- | --- | --- |
| Zendesk | Open tickets | `GET /proxy/search` with `query=type:ticket status<pending`, `sort_by=updated_at`, `sort_order=desc` (New and Open; not Pending, On-hold, Solved or Closed) |
| | Messages | `GET /proxy/ticket_comments?ticket_id=…`, names from `GET /proxy/users/{id}` |
| | Articles | `GET /proxy/help_center_articles` (published only) |
| | Post | `PATCH /proxy/tickets/{id}` with `{ ticket: { comment: { body, public } } }` |
| Intercom | Open conversations | `GET /proxy/conversation_search` with `query[field]=state`, `query[operator]==`, `query[value]=open`, `sort[field]=updated_at`, `sort[order]=descending` |
| | Messages | `GET /proxy/conversations/{id}` |
| | Articles | `GET /proxy/articles` (published only) |
| | Post | `POST /proxy/conversations/reply?id=…` with `{ type: 'admin', admin_id, message_type: 'note' or 'comment', body }`; the admin comes from `GET /proxy/me` |

Both help desks are searched for open tickets, newest first, so a long history of solved tickets never pushes the open ones out. The app reads at most 500 tickets and 1,000 articles from each; past that, the page says the list was cut.

**Safe text.** Customers write HTML. The server turns every message and article into plain text, and the pages show text only, so a `<script>` a customer typed shows as those characters. Article links open only when they start with `http://` or `https://`. Intercom reads a reply as HTML, so the app escapes the text and makes each paragraph a `<p>` and each line break a `<br>`.

**What Claude sees.** For each draft: the 8 articles that fit the ticket best, each cut to 3,000 characters, and the newest messages that fit in 12,000 characters. Claude answers with the reply, the ids of the articles it used, a confidence level and the customer's tone. An article id the app didn't send is dropped.

**Open tickets.** Open means Zendesk tickets that are New or Open, and Intercom conversations that are open.

**Posting once.** While a reply is posting, a second click is refused. After it is posted, the same reply to the same place is refused with "This reply is already posted." until the customer writes again. After an internal note, the Ticket page shows the note and offers Post as public reply, so the same text can still go to the customer. Each post carries an Idempotency-Key made of the ticket, the customer's last message, note or public, and the reply, so Truto doesn't send it twice. If the app can't tell whether a post reached the help desk, it says so and asks you to look before you post again.

The app keeps what it posted (the last reply's text included) and handed in `.data/support.json` (readable by you only). Disconnect deletes the account in Truto and forgets what the app read from it, after you confirm.

## When something goes wrong

Each help desk is read on its own: when one fails, the other still shows, with one sentence about the one that failed (signed out, missing access, plan limit, busy, slow or down). Articles are read apart from tickets: with no articles, or no access to them, the page says every ticket needs a human, and the tickets stay on screen. A Claude error (key, credit, busy, down, too large) shows on the ticket, with Try again. Truto's and Claude's own words are behind "Show details".

## Before you use it with real customers

These parts are built from the vendors' docs and checked against the stand-in, not yet against real accounts:

- how Truto's Proxy passes Intercom's search query and sort;
- the Intercom reply path and the shape of `me`;
- the language of Zendesk articles, when a help center has more than one;
- whether Truto honours the Idempotency-Key on a `PATCH`.

## Tests

```sh
npm test        # the server and the stand-in for Truto (node --test), then the pages (Vitest)
npm run build   # type check and build
npm run lint
```

`test/fake-truto.mjs` refuses what Truto, Zendesk and Intercom refuse, with a test for each refusal in `test/fake-truto.test.mjs`. Its sample data lists the oldest tickets first, solved ones first, as the help desks do, so the tests show the app still finds the open ones.

## Files

- `server/`: the app's server (Hono). `truto.mjs` is the Truto client (Bearer token, paging, retries on a 429). `zendesk.mjs` and `intercom.mjs` read and post. `helpdesk.mjs` holds what they share (plain text, safe links, limits). `drafter.mjs` asks Claude. `app.mjs` holds the routes, the draft queue and the post lock.
- `src/`: the pages (React, Vite, Tailwind). `lib/hooks.ts` holds all data fetching.
- `test/`: the stand-in for Truto, the sample data and the tests.
