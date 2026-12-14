# Build the partner demo on your own Truto account

You are a coding agent. Build this app in this empty folder: a small server-rendered web app where a user connects HubSpot and QuickBooks Online through Truto, sees their HubSpot contacts next to their unpaid QuickBooks invoices, and gives an AI agent read-only access to both apps through MCP servers.

A developer can follow this file by hand too. Every step says what to build and how to check it.

## 0. Before you write code

Ask the person three things, and wait for the answers:

1. **Their company name.** The app shows it in the header and the page titles. Use it wherever this file says `<YOUR_COMPANY>`. If they have none, use `Northwind Dental`, a dental lab, the sample business this file uses.
2. **Whether they have a Truto API token.** If they have none, help them get one (section 2). Do not ask for the token itself. Make `.env` from `.env.example`, and ask them to paste the token into it themselves, as `TRUTO_API_TOKEN=<YOUR_TRUTO_API_KEY>`. Never print the token, log it, commit it or put it in code.
3. **A tenant id** for the demo user, such as `northwind-dental`. Use it wherever this file says `<YOUR_TENANT_ID>`. Every app the user connects is stored under it.

Then build in the order of section 10, and run the tests after each step.

## 1. What the app does

| Page | What it does | Truto part it uses |
|---|---|---|
| **Connect apps** (`/`) | The user connects HubSpot and QuickBooks, and sees each account's status. | Truto Link (`@truto/truto-link-sdk`) |
| **Customers** (`/customers`) | Lists HubSpot contacts next to their unpaid QuickBooks invoices. | Proxy API |
| **Agent access** (`/agent`) | Creates a read-only MCP server for each connected app and shows the setup for Claude Code and Cursor. | Per-account MCP servers |
| Webhook endpoint | Saves each account when it connects, and marks it "Reconnect" when its sign-in stops working. | Truto webhooks |

The pages are HTML from the server. The only browser script opens Truto Link. Only the server holds the API token and talks to Truto.

## 2. Truto setup

### Get an API token

- Sign up free, with no card, at https://app.truto.one/signup. The Free plan runs this app: it uses the Proxy API and per-account MCP servers, which every plan includes.
- Make a token in the dashboard under **Settings → API tokens**, in the `development` environment. Or follow https://truto.one/setup.md, or run `truto login` with the Truto CLI.
- The token goes in `.env` only. `.env` is in `.gitignore`.

### Install the two integrations

In the dashboard's **Catalog**, install **HubSpot** and **QuickBooks** in the same environment as the token.

**QuickBooks needs the person's own Intuit app.** On the Free plan, Truto's own QuickBooks app works only for the first 30 days.

1. Create an app at https://developer.intuit.com/ (free). A QuickBooks sandbox company comes with it.
2. In the app's development keys, add the redirect URL `https://api.truto.one/connect/quickbooks/callback`, then click **Save**. Without Save, connecting fails with Intuit's "redirect_uri is invalid".
3. Truto asks for the scope `com.intuit.quickbooks.accounting` when the user connects.
4. In Truto, open **Integrations → QuickBooks → Authentication**, turn on **Use your own OAuth settings**, paste the Client ID and Client Secret, and click **Save**.

**HubSpot** uses Truto's own HubSpot app. This app only reads, so it needs `crm.objects.contacts.read`. If you add a write later, such as a note on a contact, it needs `crm.objects.contacts.write` too.

### Tenant and link tokens

- The tenant (`<YOUR_TENANT_ID>`) is the demo user's id at Truto. The server makes a link token for it, and the browser opens Truto Link with that token. The browser never sees the API token.

### Webhooks (optional, recommended)

Create a webhook in **Settings → Webhooks** for the `integrated_account` events, to `https://<your-tunnel>/webhooks/truto`. Turn on its **Active** switch: it is off by default, and no events arrive without it. Copy its signing secret into `.env` as `TRUTO_WEBHOOK_SECRET`. In development, tunnel port **3000**, where this app runs: `cloudflared tunnel --url http://127.0.0.1:3000`. A quick tunnel gets a new address each time it starts; then change the webhook's URL.

### Anything else

Read https://truto.one/docs/llms.txt, or connect the docs MCP server `https://docs-mcp.truto.one/mcp`. Ask support@truto.one when the docs do not answer.

## 3. Stack, with exact versions

Node.js 22.12 or later. ES modules (`"type": "module"`). No build step and no front-end framework.

| Part | Package and version |
|---|---|
| Server | `hono` 5.0.1, `@hono/node-server` 2.1.11 |
| Markdown (for the optional **Make this for yourself** page only) | `marked` 18.4.1 |
| Connect, in the browser | `https://esm.sh/@truto/truto-link-sdk@1.3.6` |
| Tests | Node's own `node:test` and `node:assert` |

## 4. Folder layout

```
.env.example        TRUTO_API_TOKEN, TRUTO_WEBHOOK_SECRET, DEMO_TENANT_ID
.gitignore          .env .data/ node_modules/
package.json        scripts: dev, start, test
public/connect.js   the browser script: link token, then Truto Link
src/
  main.mjs          loads settings, starts the server on 127.0.0.1:PORT
  config.mjs        reads .env
  server.mjs        createApp({ config, fetchImpl, sleep, now, log }): every route
  truto.mjs         the Truto client: Bearer, JSON, paging, 429 retry, errors
  integrations.mjs  which apps, how to read their records, how to join them
  views.mjs         the HTML pages; every value goes through esc()
  webhooks.mjs      signature check and account events
  store.mjs         .data/accounts.json (mode 0600)
test/
  fake-truto.mjs    the stand-in for the Truto API
  *.test.mjs        tests (node --test)
```

Scripts in `package.json`:

- `dev`: `node --env-file=.env --watch src/main.mjs`
- `start`: `node --env-file=.env src/main.mjs`
- `test`: `node --test test/*.test.mjs`

### Settings (`src/config.mjs`)

| Name | Default | Notes |
|---|---|---|
| `TRUTO_API_TOKEN` | none, required | Else stop with: "TRUTO_API_TOKEN is not set. Copy .env.example to .env and paste your Truto API token into it (Truto dashboard → Settings → API tokens)." |
| `TRUTO_API_URL` | `https://api.truto.one` | Trailing slashes removed. |
| `DEMO_TENANT_ID` | `<YOUR_TENANT_ID>` | |
| `TRUTO_WEBHOOK_SECRET` | empty | Empty refuses every webhook. Warn once at start. |
| `DATA_FILE` | `.data/accounts.json` | |
| `PORT` | `3000` | |

## 5. Every Truto call

Base URL `https://api.truto.one`. Every call sends `Authorization: Bearer <token>` and `Accept: application/json`, and `Content-Type: application/json` when it has a body.

**Lists** answer `{ result: [...], next_cursor }`. Follow `next_cursor` with the same query until it is null or empty, or until the list reaches its cap.

| Call | Made by | Query | Body | What the app reads |
|---|---|---|---|---|
| `GET /integrated-account` | `GET /`, `GET /customers`, `POST /api/mcp`, `POST /api/mcp/delete` | `tenant_id` | none | `id`, `status`, `integration.name`, `integration.label` |
| `POST /link-token` | `POST /api/link-token` | none | `{ tenant_id }` | `link_token` |
| `GET /proxy/contacts` | `GET /customers` | `integrated_account_id`, `limit=100`, `properties=email,firstname,lastname,company` | none | `id`, those properties |
| `GET /proxy/customers` | `GET /customers` | `integrated_account_id`, `limit=100` | none | `Id`, `DisplayName`, `CompanyName`, `PrimaryEmailAddr.Address` |
| `GET /proxy/invoices` | `GET /customers` | `integrated_account_id`, `limit=100` | none | `Id`, `DocNumber`, `Balance`, `DueDate`, `CustomerRef.value`, `BillEmail.Address` |
| `GET /integrated-account/{integrated_account_id}/mcp` | `POST /api/mcp`, `POST /api/mcp/delete` | none | none | `id`, `name` |
| `DELETE /integrated-account/{integrated_account_id}/mcp/{mcp_server_id}` | `POST /api/mcp`, `POST /api/mcp/delete` | none | none | nothing |
| `POST /integrated-account/{integrated_account_id}/mcp` | `POST /api/mcp` | none | `{ name: "truto-partner-demo", config: { methods: ["read"] }, expires_at }` | `url` (shown once, never stored or logged) |

Details:

- **Apps.** The integration names are `hubspot` (Proxy resource `contacts`) and `quickbooks` (Proxy resources `customers` and `invoices`). An account's `integration.name` is one of these.
- **Caps.** Contacts, customers and invoices each stop at 500 records.
- **HubSpot asks.** HubSpot returns only email, first and last name unless the call names more properties. The join needs `company`, so name it.
- **The three Proxy lists** run at the same time.
- **MCP servers.** Before you create, list the account's servers and delete each one named `truto-partner-demo`, so Create twice replaces them and they never pile up against the plan's limit (3 per account on the Free plan). `expires_at` is 7 days from now, as ISO time. Leave servers with other names alone. Create servers only for accounts whose `status` is `active`.
- **No idempotency keys.** This app writes nothing to HubSpot or QuickBooks. The only writes are its own MCP servers, and Create deletes the old ones first, so a repeat does not pile up. If you add a write to an app (a note, an invoice), send an `Idempotency-Key` header, so a double click or a retry writes once.

## 6. Errors, and what the page shows

Every Truto error becomes "Truto answered {status} to {METHOD} {path}: {detail}", shown in a red note on the page. The detail is the JSON body's `message`, else its `error`, else the body as text. Keep the body's `truto_error_code` on the error to decide on a retry. It never holds the token, a link token or an MCP URL.

| Truto answers | What the server does | What the page shows |
|---|---|---|
| 401 | No retry. Page status 502. | "Truto answered 401 to GET /integrated-account: …". Tell the person to check the token in `.env`. |
| 402 with `truto_error_code` (for example `unified_add_on_required`, `free_plan_connection_limit`) | No retry. 502. | Truto's message. It names the limit, and the link to upgrade or the billing page. This app uses only the Proxy API and MCP, so `unified_add_on_required` appears only if you add unified calls. |
| 429 with no `truto_error_code` | The connected app's own rate limit, passed on. Wait as `Retry-After` says (seconds or an HTTP date; 1 s when missing; at most 60 s), then retry. 3 tries in all. | Nothing, unless all 3 fail. Then Truto's message. |
| 429 with `truto_error_code` (`free_plan_call_limit`, `plan_api_rate_limit`, `plan_daily_limit`) | A plan limit, not the app's. Do not retry: the limit holds until it resets. 502. | Truto's message, with the reset time or the upgrade link it holds. |
| `Maximum of 3 tokens allowed per integrated account` (400) | 502. | The message. The account has as many MCP servers as the plan allows. |

The app's own answers:

- `GET /customers` with HubSpot or QuickBooks not connected: status 409, "Connect HubSpot first, on the Connect apps page." (or QuickBooks).
- `POST /api/mcp` with nothing active: status 409, "Connect an app first, on the Connect apps page."
- `POST /api/link-token` on a Truto error: 502 `{ error }`. The Connect page shows it under the buttons. Closing Truto Link is not an error.
- Any other error: "Something went wrong: {message}".

## 7. The app's own routes

| Route | Answer |
|---|---|
| `GET /` | **Connect apps.** Reads `GET /integrated-account` each time (Truto is the source of truth, webhooks keep the store current in between), saves each account in the store, then lists them. An account Truto calls `needs_reauth` shows as "Reconnect". On a Truto error, the page still lists the stored accounts, with the error, status 502. |
| `GET /connect.js` | `public/connect.js`, read once at start, as `text/javascript; charset=utf-8`. On a click it posts to `/api/link-token`, then runs `await authenticate(link_token, { integration })` with `import authenticate from 'https://esm.sh/@truto/truto-link-sdk@1.3.6'` and `integration` `hubspot` or `quickbooks`, then reloads the page. A rejection equal to `'closed'` means the user closed Truto Link: show nothing. Show any other rejection under the buttons. |
| `POST /api/link-token` | `{ link_token }`. |
| `GET /customers` | **Customers.** |
| `GET /agent` | **Agent access.** |
| `POST /api/mcp` | A form post. Creates the servers and answers the Agent access page with the snippets, with `Cache-Control: no-store`. |
| `POST /api/mcp/delete` | A form post. Deletes this app's servers on every account of the tenant. Answers "Deleted 2 MCP servers." or "No MCP servers to delete." |
| `POST /webhooks/truto` | Section 8. |
| `GET /setup`, `GET /setup.js`, `GET /SETUP.md` | **Make this for yourself**, optional. Copy this file into the project as `SETUP.md`. `/setup` renders it with `marked`, with raw HTML escaped, and keeps the text in a hidden `textarea`. `/setup.js` (`public/setup.js`, as `text/javascript; charset=utf-8`) shows a **Copy prompt** button that copies the text; when the clipboard refuses, it shows the `textarea` selected, with "Press Ctrl C to copy the prompt". `/SETUP.md` sends the file as a download. |

The server listens on `127.0.0.1`, never `0.0.0.0`.

**A tunnel reaches every route.** Add a check: every `/api/*` request whose `Host` is not `127.0.0.1`, `localhost` or `[::1]` (any port) gets 403 "This app answers /api only on this computer." Then a tunnel can reach only the pages you choose and `/webhooks/truto`.

MCP snippets, one key per server, `{integration}-{first 8 characters of the account id}`:

- Claude Code: `claude mcp add --transport http hubspot-1a2b3c4d <url>`, one per server, a blank line between.
- Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "hubspot-1a2b3c4d": { "url": "<url>" } } }`, 2-space JSON.

## 8. Webhooks

- Read the raw body first. Check `X-Truto-Signature`, which is `format=sha256,v=<signature>`: the signature is the URL-safe Base64 (no padding) of HMAC-SHA256 of the raw body with the webhook secret. Compare in constant time (`timingSafeEqual`). On a mismatch, or with no secret set, answer 401 `{ error: "Invalid signature" }`. Then parse JSON, or answer 400 `{ error: "The body is not JSON" }`.
- The body is `{ "id": "<event id>", "event": "integrated_account:active", "payload": { "id": "<account id>", "tenant_id": "<tenant>", "integration": { "name": "hubspot", "label": "HubSpot" }, ... } }`, the same account shape as `GET /integrated-account`.
- Drop a repeat delivery of the same event `id` (keep the last 500 ids).
- `integrated_account:active` and `:reactivated` set the account Active. `:authentication_error` and `:stale` set it to Reconnect. `:deleted` removes it. Ignore other events, and events for another tenant.
- The store is `.data/accounts.json`, written with mode 0600. It keeps `{ id, integration, label, status, updated_at }` per account, and nothing secret.

## 9. Pages

### Look

- Every page has a white header with `<YOUR_COMPANY>` in bold on the left and the nav on the right: **Connect apps**, **Customers**, **Agent access**, and last **Make this for yourself** when you build the optional page in section 7. The current page's link has `aria-current="page"`, bold and underlined.
- The page title is "{Page} · <YOUR_COMPANY>".
- Content at most 860 px wide, 24 px padding. System font, 16 px, line height 1.5. Text `#1a1a1a` on `#fafafa`.
- Buttons: black fill, white text, 6 px corners, at least 44 px high. Secondary buttons: white fill, black text and border. Visible focus ring (`2px solid #1a56db`).
- Notes: a yellow box (`#fff7e0`); errors a red one (`#fdecec`).
- Tables: white, a light line under each row. Money right-aligned with tabular figures and 2 decimals.

### Each page and its states

| Page | Empty | Error |
|---|---|---|
| Connect apps | "No apps connected yet." under a **Connect HubSpot** and a **Connect QuickBooks** button | A red note; the stored accounts still show |
| Customers | "No contact has an unpaid invoice. Contacts and customers are matched by email, then by company name." | A red note |
| Agent access | The two buttons only | A red note |

- **Connect apps.** The table has App, Status (Active, or Reconnect in red) and the first 8 characters of the account id. A button disables itself while Truto Link is open. After the user connects, the page reloads.
- **Customers.** A line "3 contacts, 4 customers and 6 invoices read through the Proxy API.", then a table: Contact (name, email), Open invoices ("#1015: 954.75 due 2026-11-30", one per line), Owed. Sorted by Owed, largest first.
- **The join.** An invoice belongs to a contact when the invoice's `BillEmail.Address` or its customer's email equals the contact's email (case-insensitive). Else, when the customer's `CompanyName` (or `DisplayName`) equals the contact's `company`. Only invoices with `Balance` > 0 count.
- **Agent access.** "Give an AI agent read-only access to each connected app, through one MCP server per account. Each server stops working after 7 days." Two forms: **Create MCP servers** and **Delete MCP servers**. After Create: "Copy these now: each URL is shown once. Anyone with a URL can read that app's data until the server stops working or you delete it." Then the Claude Code and Cursor snippets, then: Ask the agent "Which of my HubSpot contacts have an unpaid QuickBooks invoice?"

### Layout

- **800 px:** the same as desktop; wide tables scroll inside their own box, never the page.
- **375 px:** 16 px padding. The nav wraps under the company name. The Owed column hides, and each row shows "Owed 954.75" under the contact. Nothing scrolls sideways.

### Motion and keys

The app has no animation, so reduced motion needs nothing. Everything works with Tab and Enter; the forms post without a script.

## 10. Build order, demo mode and tests

1. The Truto client and `test/fake-truto.mjs`, with tests.
2. The routes and pages, with tests against the stand-in.
3. Webhooks.
4. Optional, a demo mode: start the stand-in with sample data, for Northwind Dental's contacts, customers and invoices, and point `TRUTO_API_URL` at it, so the pages work with no account. Connect buttons open the real Truto Link, so they do not work in the demo.

### The stand-in for Truto (`test/fake-truto.mjs`)

A real HTTP server on `127.0.0.1` with a random port. It records every call. It refuses what the real Truto API refuses, and each refusal has a test:

- 401 without `Authorization: Bearer <the test token>`.
- `POST /link-token`: 400 without `tenant_id`.
- Proxy calls: 400 without `integrated_account_id`; 404 for an unknown account; 400 "Method X is not defined for resource Y" for a resource or method the account lacks.
- `POST /integrated-account/{id}/mcp`: 400 without `name`; 400 when `expires_at` is less than 60 seconds ahead; the per-account limit (3) with "Maximum of 3 tokens allowed per integrated account"; 404 for an unknown account.
- 429 once on chosen paths, with `Retry-After`, to test the retry. A 429 with `truto_error_code` to test that plan limits are not retried.
- Pages of 1 record by default, so every test follows `next_cursor`.
- 404 "Not Found" for anything else.

### Tests to write

- Each route above, each error row of section 6, paging, the caps, the join (by email, by company, no match, paid invoices left out), the MCP replace and delete, and the webhook signature (good, bad, missing secret, not JSON, repeat).
- That every value from HubSpot or QuickBooks is escaped in the HTML.
- That no page, answer or log holds the token or an MCP URL.

## 11. Security

- The API token lives only in `.env` and the server's memory. Never send it to the browser, a page, a log, an error message or git.
- MCP URLs work like passwords. Show them once, with `Cache-Control: no-store`. Never store or log them; log at most `https://api.truto.one/mcp/trtmcp_…1a2b`.
- Escape every value from HubSpot, QuickBooks or Truto before it goes into HTML: `&`, `<`, `>`, `"` and `'`.
- `.env` and `.data/` are in `.gitignore`.
- Bind the server to `127.0.0.1`.

## 12. Done when

Check each with the person's real Truto account:

- [ ] `npm test` passes.
- [ ] With `.env` set, `npm run dev` starts on `http://127.0.0.1:3000` and **Connect apps** says "No apps connected yet."
- [ ] **Connect HubSpot** and **Connect QuickBooks** open Truto Link. After connecting, each shows **Active**.
- [ ] **Customers** lists contacts with unpaid invoices from the person's own data. If none match, add a HubSpot contact with the email of a QuickBooks sandbox customer that has an open invoice.
- [ ] **Create MCP servers** shows the Claude Code and Cursor setup. Clicking it again replaces the servers; it does not add more. `claude mcp add …` works, and the agent can read but not write.
- [ ] **Delete MCP servers** removes them.
- [ ] With the webhook set up, deleting an account in Truto removes it from **Connect apps** after a reload.
- [ ] A request to `/api/link-token` through the tunnel gets 403.
- [ ] A wrong token in `.env` shows "Truto answered 401" on **Connect apps**.
- [ ] At 375 px and 800 px wide, nothing scrolls sideways.
- [ ] `git status` shows no `.env` and no `.data/`.
