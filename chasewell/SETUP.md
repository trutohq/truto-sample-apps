# Build Chasewell on your own Truto account

You are a coding agent. Build **Chasewell** in this empty folder: a web app that shows a small business who owes it money, by joining its HubSpot contacts with its unpaid QuickBooks Online invoices through Truto. It also gives an AI agent read-only access to both apps through MCP servers.

A developer can follow this file by hand too. Every step says what to build and how to check it.

## 0. Before you write code

Ask the person three things, and wait for the answers:

1. **Their company name.** The app shows it in the sidebar and signs the reminder emails with it. Use it wherever this file says `<YOUR_COMPANY>`. If they have none, use `Northwind Dental`, a dental lab, the sample business this file uses.
2. **Whether they have a Truto API token.** If they have none, help them get one (section 2). Do not ask for the token itself. Make `.env` from `.env.example`, and ask them to paste the token into it themselves, as `TRUTO_API_TOKEN=<YOUR_TRUTO_API_KEY>`. Never print the token, log it, commit it or put it in code.
3. **A tenant id** for their workspace, such as `northwind-dental`. Use it wherever this file says `<YOUR_TENANT_ID>`. Every app they connect is stored under it.

Then build in the order of section 11, and run the tests after each step.

## 1. What Chasewell does

- **Overview:** what is outstanding and overdue, an ageing bar, a trend over the last 8 weeks, and "Chase first": the five customers to chase, by money and age.
- **Collections:** every customer who owes money, with search, sort, keyboard navigation and a side sheet per customer. The sheet shows the invoices, a reminder email to copy, and the reminder history. **Mark as reminded** writes a note on the customer's HubSpot contact.
- **AI agent:** creates one read-only MCP server per connected app, and shows the setup for Claude Code and Cursor.
- **Connections:** connects HubSpot and QuickBooks through Truto Link, shows each one's status, and disconnects one so the person can connect a different account.
- **Under the hood:** a drawer that shows the Truto calls behind the current screen, with secrets hidden.
- **Demo mode:** `npm run demo` runs everything on sample data with no Truto account.

The browser only talks to Chasewell's own server. Only the server holds the API token and talks to Truto.

## 2. Truto setup

### Get an API token

- Sign up free, with no card, at https://app.truto.one/signup. The Free plan runs Chasewell: it uses the Proxy API and per-account MCP servers, which every plan includes.
- Make a token in the dashboard under **Settings → API tokens**, in the `development` environment. Or follow https://truto.one/setup.md, or run `truto login` with the Truto CLI.
- The token goes in `.env` only. `.env` is in `.gitignore`.

### Install the two integrations

In the dashboard's **Catalog**, install **HubSpot** and **QuickBooks** in the same environment as the token.

**QuickBooks needs the person's own Intuit app.** On the Free plan, Truto's own QuickBooks app works only for the first 30 days.

1. Create an app at https://developer.intuit.com/ (free). A QuickBooks sandbox company comes with it.
2. In the app's development keys, add the redirect URL `https://api.truto.one/connect/quickbooks/callback`, then click **Save**. Without Save, connecting fails with Intuit's "redirect_uri is invalid".
3. Truto asks for the scope `com.intuit.quickbooks.accounting` when the person connects.
4. In Truto, open **Integrations → QuickBooks → Authentication**, turn on **Use your own OAuth settings**, paste the Client ID and Client Secret, and click **Save**.

**HubSpot** uses Truto's own HubSpot app. Its scopes must include `crm.objects.contacts.read` and `crm.objects.contacts.write`: HubSpot files notes under the contacts scopes, and **Mark as reminded** writes notes. If the person changed the HubSpot scopes, check that both are there.

### Tenant and link tokens

- The tenant (`<YOUR_TENANT_ID>`) is the workspace's id at Truto. The server makes a link token for it, and the browser opens Truto Link with that token. The browser never sees the API token.
- To reconnect an account, the server makes a link token for that account instead.

### Webhooks (optional, recommended)

Create a webhook in **Settings → Webhooks** for the `integrated_account` events, to `https://<your-tunnel>/webhooks/truto`. Turn on its **Active** switch: it is off by default, and no events arrive without it. Copy its signing secret into `.env` as `TRUTO_WEBHOOK_SECRET`. In development, tunnel port **3001** (the app server), not 3000: `cloudflared tunnel --url http://127.0.0.1:3001`.

### Anything else

Read https://truto.one/docs/llms.txt, or connect the docs MCP server `https://docs-mcp.truto.one/mcp`. Ask support@truto.one when the docs do not answer.

## 3. Stack, with exact versions

Node.js 22.12 or later. ES modules everywhere (`"type": "module"`).

| Part | Package and version |
|---|---|
| Server | `hono` 5.0.1, `@hono/node-server` 2.1.11 |
| Pages | `react` and `react-dom` ^19.3.1, `react-router` ^7.18.7, `@tanstack/react-query` ^5.108.7, `@tanstack/react-table` ^8.21.3 |
| Build | `vite` ^8.4.2, `@vitejs/plugin-react` ^6.3.1, `typescript` ~5.9.3 |
| Styles | `tailwindcss` and `@tailwindcss/vite` ^4.3.5, `tw-animate-css`, `class-variance-authority`, `clsx`, `tailwind-merge`, `@fontsource-variable/inter` ^5.3.1 |
| Parts | `radix-ui` ^1.8.4, `cmdk` ^1.1.1, `sonner` ^2.0.8, `lucide-react` ^1.90.0, `simple-icons` ^16.40.0 |
| Motion | `motion` ^15.0.2, `gsap` ^3.15.1, `@gsap/react` ^2.1.2, `@number-flow/react` ^0.6.2 |
| Connect | `@truto/truto-link-sdk` 1.3.6: `await authenticate(link_token, { integration, noBack: true })` with `import authenticate from '@truto/truto-link-sdk'`. A rejection equal to `'closed'` means the person closed Truto Link: show nothing. Else toast "Connected" and read the accounts again. |
| Tests | `vitest` ^5.1.2, `jsdom` ^31.2.0, `@testing-library/react` ^16.3.3, `@testing-library/dom` ^10.4.2, `@testing-library/user-event` ^14.6.15, `playwright-core` 1.66.0 (for `npm run check:connect`) |
| Types | `@types/react` ^19.3.3, `@types/react-dom` ^19.3.0 |
| Lint | `eslint` ^10.16.0, `typescript-eslint` ^8.75.0, `eslint-plugin-react-hooks` ^7.1.1 |

Put `hono` and `@hono/node-server` in `dependencies`, the rest in `devDependencies`.

## 4. Folder layout

```
.env.example        TRUTO_API_TOKEN, TRUTO_WEBHOOK_SECRET, DEMO_TENANT_ID, BUSINESS_NAME
.gitignore          .env .data/ node_modules/ dist/ *.tsbuildinfo
index.html          sets the theme class before the page draws
tsconfig.json       strict, noEmit, jsx react-jsx, moduleResolution bundler, types vite/client, paths @/* → ./src/*; includes src and shared, excludes src/__tests__
eslint.config.js    typescript-eslint recommended and react-hooks, for src
vite.config.ts      React, Tailwind, alias @ → ./src, proxy /api and /webhooks to 127.0.0.1:3001
vitest.config.ts    jsdom, src/**/*.test.{ts,tsx}
server/
  main.mjs          npm start: serves dist/ and the API on 127.0.0.1:PORT
  app.mjs           createApp({ config, fetchImpl, sleep, now, log, distDir, callTimeoutMs }): returns the Hono app with every route.
                    Defaults: fetchImpl = fetch, sleep = setTimeout as a promise, now = () => Date.now()
                    (a number, in ms), log = console.log (one function, called with one line of text)
  config.mjs        reads .env into config: { token, apiUrl, tenantId, businessName, webhookSecret, dataFile, port }
  truto.mjs         the Truto client: Bearer, JSON, paging, 429 retry, errors
  hubspot.mjs       contacts and reminder notes
  quickbooks.mjs    customers and invoices
  collections.mjs   the join and the numbers
  mcp.mjs           MCP servers
  webhooks.mjs      signature check and account events
  store.mjs         .data/accounts.json (mode 0600)
  underTheHood.mjs  the last 25 requests, secrets hidden
shared/             code the server and the pages share: ageing, reminder, trend, insight, format
scripts/
  serve.mjs         export startDev({ config, label, port = 3000, apiPort = 3001 }) → { close }:
                    createApp({ config }) on 127.0.0.1:apiPort, then Vite (dev server) on 127.0.0.1:port
  dev.mjs           npm run dev: loads .env, then startDev
  demo.mjs          npm run demo: the stand-in Truto, then startDev with config.demo = true and
                    config.restoreDemoAccount(integration), which puts the app's sample account back
  check-connect-window.mjs  npm run check:connect (section 11)
src/
  main.tsx, App.tsx (export App), providers.tsx (export Providers, makeQueryClient), index.css
  components/       shell, command menu, shortcut sheet, under the hood, copy button, ui/
  lib/              api, hooks, nav, shortcuts, theme, remind, columns
  pages/            Overview, Collections, CustomerSheet, Agent, Connections, MakeThisForYourself, NotFound
  __tests__/        page tests
test/
  fake-truto.mjs    the stand-in for the Truto API
  seed.mjs          Northwind Dental's sample HubSpot and QuickBooks data
  *.test.mjs        server tests (node --test)
```

Scripts in `package.json`:

- `dev`: `node scripts/dev.mjs`
- `demo`: `node scripts/demo.mjs`
- `build`: `tsc --noEmit && vite build`
- `start`: `node --env-file=.env server/main.mjs`
- `test`: `node --test test/*.test.mjs && vitest run`
- `check:connect`: `node scripts/check-connect-window.mjs`
- `lint`: `eslint src`

### Settings (`server/config.mjs`)

| Name | Default | Notes |
|---|---|---|
| `TRUTO_API_TOKEN` | none, required | Else stop with: "TRUTO_API_TOKEN is not set. Copy .env.example to .env and paste your Truto API token into it (Truto dashboard → Settings → API tokens)." |
| `TRUTO_API_URL` | `https://api.truto.one` | Trailing slashes removed. |
| `DEMO_TENANT_ID` | `<YOUR_TENANT_ID>` | |
| `BUSINESS_NAME` | `<YOUR_COMPANY>` | |
| `TRUTO_WEBHOOK_SECRET` | empty | Empty refuses every webhook. Warn once at start. |
| `DATA_FILE` | `.data/accounts.json` | |
| `PORT` | `3000` | Under `npm start`, the pages and the API share this port. Under `npm run dev` and `npm run demo`, the pages are on 3000 and the API on 3001. |

## 5. Every Truto call

Base URL `https://api.truto.one`. Every call sends `Authorization: Bearer <token>` and `Accept: application/json`, and `Content-Type: application/json` when it has a body. A write sends `Idempotency-Key` where this table says so.

**Lists** answer `{ result: [...], next_cursor }`. Follow `next_cursor` with the same query until it is null or empty, or until the list reaches its cap. Send `limit=100` on Proxy lists.

| Call | Query | Body | What the app reads |
|---|---|---|---|
| `GET /integrated-account` | `tenant_id` | none | `id`, `status`, `integration.name` |
| `DELETE /integrated-account/{integrated_account_id}` | none | none | nothing. Truto answers 200 `{ id }` and deletes the account's MCP servers with it. A 404 means the account is already gone: count it as disconnected. Truto deletes any account in the token's environment, whatever its tenant, so check the account is the tenant's first. Never retried. |
| `POST /link-token` | none | `{ tenant_id }` to connect, or `{ integrated_account_id }` to reconnect. Never both: Truto refuses that with 400. | `link_token` |
| `GET /proxy/contacts` | `integrated_account_id`, `limit=100`, `properties=email,firstname,lastname,company,phone,jobtitle`, `associations=notes` | none | `id`, those properties, `associations.notes.results[].id` |
| `GET /proxy/contacts/{contact_id}` | the same, without `limit` | none | the same, for one contact. Only before a write with a `-r` key (see Reminder notes). |
| `POST /proxy/notes-batch-read` | `integrated_account_id` | `{ properties: ["hs_note_body", "hs_timestamp"], inputs: [{ id: "<note id>" }, …] }`, at most 100 inputs | `results[].id`, `results[].properties.hs_note_body`, `results[].properties.hs_timestamp`. HubSpot answers 200, or 207 with the ids it could not read in `errors`. |
| `GET /proxy/notes/{note_id}` | `integrated_account_id`, `properties=hs_note_body,hs_timestamp` | none | `id`, `properties.hs_note_body`, `properties.hs_timestamp`. Only when Truto refuses the batch read itself (see Reminder notes). |
| `POST /proxy/notes` | `integrated_account_id` | see below | `id`, `properties` |
| `GET /proxy/customers` | `integrated_account_id`, `limit=100` | none | `Id`, `DisplayName`, `CompanyName`, `PrimaryEmailAddr.Address`, `PrimaryPhone.FreeFormNumber` |
| `GET /proxy/invoices` | `integrated_account_id`, `limit=100` | none | `Id`, `DocNumber`, `Line`, `Balance`, `TotalAmt`, `TxnDate`, `DueDate`, `MetaData.LastUpdatedTime`, `CurrencyRef.value`, `ExchangeRate`, `HomeBalance`, `HomeTotalAmt`, `CustomerRef.value` |
| `GET /integrated-account/{integrated_account_id}/mcp` | none | none | `id`, `name` |
| `DELETE /integrated-account/{integrated_account_id}/mcp/{mcp_server_id}` | none | none | nothing |
| `POST /integrated-account/{integrated_account_id}/mcp` | none | `{ name: "chasewell", config: { methods: ["read"] }, expires_at }` | `url` (shown once, never stored or logged) |

Details:

- **Time limit.** Each try of a Truto call stops after 20 seconds (`callTimeoutMs`). The call fails at once as a network error after the request left (section 6), with the details "Could not reach Truto for {METHOD} {path}: no answer within 20 s" (the limit in seconds: "0.2 s" for 200 ms). It is never tried again, not even a read. For the note write, the `unconfirmed` sentence says "Truto didn't answer in time" in place of "the connection to Truto dropped".
- **Caps.** Contacts, customers and invoices each stop at 1,000 records. A list that holds 1,000 records counts as capped, and `capped` names it ("HubSpot contacts", "QuickBooks customers", "QuickBooks invoices"). The screens say one sentence for all of them: "Showing the first 1,000 HubSpot contacts and QuickBooks invoices, so the totals may miss some."
- **HubSpot asks.** HubSpot returns only email, first and last name unless the call names more properties, so name them all.
- **Reminder notes.** Read notes only for contacts of customers who owe money. Take each contact's 5 newest note ids (a longer id is newer; among equal lengths, the larger string), read them with `POST /proxy/notes-batch-read`, 100 ids per call, and keep only notes whose text starts with "Payment reminder sent on". Strip HTML from the note body before showing it. Take `results` from the answer, or the answer itself when it is a list; any other shape counts as a failed batch. When Truto itself refuses the batch read (400 or 404 without `truto_is_remote_error`, for example an environment whose HubSpot has no `notes-batch-read`), read each note with `GET /proxy/notes/{note_id}`, 4 at a time.
- **A note that fails to load never fails the page.** A failed batch, or an id missing from the answer, leaves those notes out and counts the customer. The collections answer `remindersMissing`, and each such customer has `historyUnavailable: true`. Both Overview (at the top, above the insight line) and Collections (above the table) say "Couldn't load the reminder history for 3 customers. Check their notes in HubSpot before you remind them." (or "for 1 customer"). Those customers show "Unavailable" in place of "Never", the **Not reminded** filter leaves them out, and **Remind selected** skips them ("Reminder history unavailable"); one by one they can still be reminded. A failed contacts, customers or invoices list still fails the page.
- **The note write** (`POST /proxy/notes`) body:

  ```json
  {
    "properties": { "hs_timestamp": "<ISO time now>", "hs_note_body": "Payment reminder sent on 11 Dec 2026 for invoice #1015 (954.75 USD)" },
    "associations": [{ "to": { "id": "<contact id>" }, "types": [{ "associationCategory": "HUBSPOT_DEFINED", "associationTypeId": 202 }] }]
  }
  ```

  For several invoices: "Payment reminder sent on 11 Dec 2026 for invoices #1015 (954.75 USD), #1016 (67500 JPY)". Each amount is a plain number with its currency's own decimals (none for yen), then the invoice's currency code (`USD` when it has none). The history shows a reminder note as "For invoice #1015 ($954.75)" ("For invoices #1015 ($954.75), #1016 (¥67,500)"), each amount in its currency's money format. An invoice number is free text ("INV 7", "A (2)"), so read each `#…` piece up to its last "(amount)". An older note without a code uses the customer's currency (else USD); a note in any other form shows as it is.
- **Idempotency key of the note.** `chasewell-reminder-` plus the first 40 hex characters of SHA-256 of `contactId|YYYY-MM-DD|invoiceId:balance|...`. Why: a double click, or a retry after a timeout, writes one note, not two. Truto keeps an error answer under its key for 24 hours too, so after a click whose write failed, the next click adds `-r1`, then `-r2`, … to the key, or it gets the old error. Before it sends a `-r` key, it reads that one contact again (`GET /proxy/contacts/{contact_id}`) and its notes: a failed write may still have written the note, and then that note is the answer.
- **One reminder per contact per day.** When the customer already has a reminder note dated today (UTC), answer with that note and write nothing. A second click for the same contact and day while the first still writes waits for it and gets the same answer. A note's `at`, and `lastReminder`, are HubSpot's `hs_timestamp` text exactly as HubSpot gave it (`2026-12-10T09:00:00Z` stays so): never turn it into a Date and back.
- **The 429 retry inside one click.** Only a 429 without `truto_error_code` is retried with a new key: the key with `-retry1`, then `-retry2`, added (for example `chasewell-reminder-…-retry1`, or `chasewell-reminder-…-r1-retry1` on a later click). No other retry of a write changes the key (section 6).
- **MCP servers.** Create replaces the servers named `chasewell`, so they never pile up against the plan's limit (3 per account on the Free plan), and the agent is never left without a working address. For each account: list its servers, then create the new one. Delete the old `chasewell` ones only after every account has its new server. When a create fails, delete the new servers this click made, keep the old ones, and fail. When Truto refuses a create with 400 "Maximum of N tokens allowed per integrated account", delete that account's old `chasewell` servers and create once more; if it had none, answer 409 `mcp_limit`: "{App} already has as many MCP servers as Truto allows on one connection, and the others were not made by Chasewell. Delete some in the Truto dashboard, or ask Truto to raise the limit." (Truto's message in the details). `expires_at` is 7 days from now, as ISO time. Leave servers with other names alone. A second Create while one runs (two tabs, a double click) waits for it and gets the same answer; a Delete while one runs waits for it, then deletes.
- **Invoices.** `DueDate` falls back to `TxnDate`. `CurrencyRef.value` falls back to `USD`. An invoice is open when `Balance` > 0. `ExchangeRate`, `HomeBalance` and `HomeTotalAmt` are there only when QuickBooks has multicurrency on (see Money in section 8).
- **What an invoice was for.** Read the `Line` items of type `SalesItemLineDetail`, `GroupLineDetail` and `DescriptionOnly`. An item is its description, or else its item's name; a bundle (`GroupLineDetail`) is its bundle's name, or its description, and with neither, the items inside it. Drop empty and repeated items. One or two items: "a and b". More: "a, b and 3 more" (the count after repeats are dropped). Cut an item longer than 60 characters to its first 59 and "…". With no item, the summary is null.

## 6. Errors, and what the screen shows

The server answers the browser with `{ error, code, details }` (502 for a failed Truto call, with `truto_status`). `error` is one plain sentence: whose side the problem is on and what to do. `details` is the raw text, "Truto answered {status} to {METHOD} {path}: {detail}" (the JSON body's `message`, else its `error`, else the body as text), or "Could not reach Truto for {METHOD} {path}: {reason}". The page shows `error`, and `details` behind **Show details**. Neither ever holds the token, a link token or an MCP URL.

An error is the connected app's when Truto's body has `truto_is_remote_error: true`; `{App}` below is the app of the account the call was for, always written "HubSpot" or "QuickBooks Online" (never Truto's own label, which can say "QuickBooks"). When the call names no account (for example deleting an MCP server), `{App}` is "The connected app" at the start of a sentence and "the connected app" inside one. Every app name the screens show uses these two names too.

| Truto answers | What the server does | What the screen shows (`code`) |
|---|---|---|
| 502, 503 or 504 with `truto_is_remote_error` (the app is down) | A read (GET, and the notes batch read) is tried again after 250 ms, then 750 ms: 3 tries in all. A write is not sent again, with any key: the write may have happened before the error, and Truto keeps the error under its key. | "{App} isn't answering right now. That's on {App}'s side, and your data is safe. Try again in a few minutes." (`app_down`) |
| 500 with `truto_is_remote_error` | No retry. | The same sentence (`app_down`). |
| 500, 502, 503 or 504 without `truto_is_remote_error` (Truto itself), for example Truto's generic `{ statusCode: 500, error: "Internal Server Error", message: "Internal server error", request_id }` | Reads with 502, 503 or 504 are tried again as above; a 500 is not. | "Truto isn't answering right now. Your data is safe. Try again in a minute." (`truto_down`) |
| Network error before the request left (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN` on the fetch error's `cause`; when several addresses were tried, the cause is an `AggregateError` with no code, and it counts only when every one of its `errors` has one of these codes) | A read is tried again as above. A write with an idempotency key is sent once more with the **same** key; Truto never saw the first one. A write without a key is not sent again. | "Truto isn't answering right now. Your data is safe. Try again in a minute." (`truto_down`) |
| Network error after the request left (the connection reset or closed) | A read is tried again as above. A write is **not** sent again: Truto keeps a key's answer only after the write ends, so a second send while the first still runs would write a second note. The next click sends the same key, and Truto answers with the first write's answer. | For the note write: "Couldn't confirm the note reached HubSpot: the connection to Truto dropped. Wait a minute, then mark as reminded again: Chasewell sends the same request, so HubSpot keeps one note." (`unconfirmed`). Otherwise the `truto_down` sentence. |
| 401 | No retry. | "Truto didn't accept Chasewell's API token. Check TRUTO_API_TOKEN in the .env file, then restart Chasewell." (`truto_token`) |
| 401 with `truto_is_remote_error` (the app's sign-in ended) | No retry. | "{App} signed Chasewell out. Reconnect it on the Connections page, then try again." (`app_signed_out`) |
| 402, or 429 with `truto_error_code` (`free_plan_call_limit`, `plan_api_rate_limit`, `plan_daily_limit`, `unified_add_on_required`, `free_plan_connection_limit`) | A plan limit. No retry: the limit holds until it resets. | "Your Truto plan's limit is reached. Check your plan and usage in the Truto dashboard, then try again." (`plan_limit`). Truto's own message, with the reset time or upgrade link, is in the details. |
| 429 with no `truto_error_code` | A rate limit. Wait as `Retry-After` says (seconds or an HTTP date; 1 s when missing; at most 60 s), then retry, any method. 3 tries in all. | Nothing, unless all 3 fail. Then "{App} is getting too many calls right now. Wait a minute, then try again." (`app_busy`), or "Truto is getting too many calls right now. Wait a minute, then try again." (`truto_busy`). |
| 403 or `MISSING_SCOPES` on the note write | 502. | "Couldn't write the note to HubSpot. HubSpot did not allow Chasewell to add notes. Reconnect HubSpot and approve all the access it asks for." (`missing_scope`) |
| Any other 4xx | No retry. | "{App} refused this request. Try again; if it keeps happening, the details say why." ("Truto refused …" when it is Truto's) (`truto_error`) |
| Not a Truto answer at all (a bug in Chasewell, an answer of an unexpected shape) | 500, no retry. | "Something went wrong while reading your data. Try again." (`unexpected`), with the error's own message in the details |
| A failed note read (one note, or a whole batch) | Never fails the page: section 5, Reminder notes. | The page, and above the table the full sentence from section 5 ("Couldn't load the reminder history for N customers. Check their notes in HubSpot before you remind them."). |

A failed note write puts "Couldn't write the note to HubSpot." before the sentence. When the browser cannot reach Chasewell's own server, the page says "Chasewell's server is not reachable. Check that it is running."

**Truto Link.** The Link SDK rejects with a plain string (`closed`, `blocked`) or an Error with Truto's `error_type` on it. When the Connect window closes with an error other than `closed`, the page says, in a "Couldn't connect" toast: for `invalid_token` "The connect link expired. Try Connect again."; for `app_credentials_not_configured` "This app isn't set up in your Truto environment yet. Install it in the Truto dashboard, then try again."; for `connection_error`, `post_install_error`, `validation_error` and `rapid_form_error` "{App} didn't finish connecting. Try again; if it keeps happening, check the app's settings in the Truto dashboard."; for `blocked` "Your browser blocked the Connect window. Allow pop-ups for this page, then try again."; else "Connecting {App} didn't work. Try again." Truto's raw error goes to the browser console.

Before it opens the window, the page checks that Truto Link's page answers (a `no-cors` fetch to `https://app.truto.one/connect-account`, stopped after 15 seconds). Any answer counts. A network error or the time limit means it is out of reach: the window is not opened, and the toast says "Truto's Connect window can't be reached. Check your internet connection and try again." The window must sit above every layer of the page except the toasts, which stay above it, in Dark, Light and Match the system: `npm run check:connect` opens it in a real browser in each theme and checks that a click in the middle lands on it.

The app's own answers:

- 409 `not_connected`: "Connect HubSpot and QuickBooks Online to see who owes you money.", naming only the apps not connected ("Connect QuickBooks Online to see …"). The page shows **Connect your apps** and a **Go to Connections** button.
- 409 `needs_reconnect`: "Reconnect HubSpot to load your collections." The page shows **Reconnect your apps**. An account is "reconnect" when Truto says `needs_reauth`, or after an `authentication_error` or `stale` event. An account in any other status (such as `connecting`) is read as usual.
- 404 `not_found` on a reminder: "This customer no longer owes money, or is not in QuickBooks."
- 409 `no_contact`: "This customer has no HubSpot contact with the same email, so there is nowhere to write the note."
- 409 on Create MCP servers with nothing connected: "Connect an app first, on the Connections page."
- 404 for an unknown link-token account: "That account is not one of this workspace's connections."

## 7. The app's own routes

| Route | Answer |
|---|---|
| `GET /api/accounts` | `{ workspace: { name, tenantId, demo }, apps: [{ integration, label, description, account: { id, status } or null }] }`. `status` is Chasewell's own word: `active`, `reconnect` (Truto's `needs_reauth`, and after an `authentication_error` or `stale` event), else Truto's status as it is (such as `connecting`). The store and the webhook `result` use the same words. Reads `GET /integrated-account` each time and writes each account to the store: Truto is the source of truth, webhooks keep the store current in between. Every route that reads the accounts does the same. |
| `POST /api/link-token` | No body, `{}`, or `{ integrated_account_id }`. A body that is not a JSON object, or an id that is not a non-empty string, gets 400 `bad_request` and no Truto call. Checks the account is the tenant's (else 404). Answers `{ link_token }`. |
| `DELETE /api/accounts/:id` | Checks the account is the tenant's (else 404 `not_found`, and nothing is sent to Truto). Deletes it with `DELETE /integrated-account/{id}`, forgets it in the store, and drops the kept collections, so the next read uses the account connected next. Answers `{ disconnected: id }`. |
| `POST /api/demo/connect` | Only under `npm run demo` (else 404). Body `{ integration }`, `hubspot` or `quickbooks` (else 400). Puts the app's sample account back in the stand-in. Answers `{ connected }`. |
| `GET /api/collections` | Section 8's data, with `remindersMissing` (customers whose reminder history did not load), and `Cache-Control: no-store`. Reads `GET /integrated-account` each time, and answers from the last read for 60 seconds while the accounts are the same, so moving between pages does not read every list again. `?fresh=1` (the **Refresh** button) always reads again, and so does the read after a webhook. The pages keep what they read for 60 seconds, so moving from Overview to Collections reads nothing; after that a page shows the last data at once and reads again behind it. |
| `POST /api/customers/:id/reminders` | `:id` is the QuickBooks customer's `Id`. Writes the note. Uses the data from the last 10 minutes, else reads again. Answers `{ note: { id, text, at }, lastReminder }`, where `lastReminder` is the newest reminder's `at`. |
| `POST /api/mcp` | Creates the servers for every active account. Answers `{ servers: [{ key, integration, url }], expiresAt, expiresInDays: 7, snippets: { claudeCode, cursor } }` with `Cache-Control: no-store`. |
| `DELETE /api/mcp` | Deletes this app's servers. Answers `{ deleted }`. |
| `GET /api/under-the-hood` | `{ requests: [...] }`, the last 25, newest first. A request is `{ id, route: "GET /api/collections", at, ms, status, calls }`; a call is `{ method, path, query, account: { id, app } or null, status (a number or "network error"), ok, retry, attempt, idempotent, ms, records, more, sample }`. |
| any other `/api/*` | 404 `{ error: "Not found" }`. |
| `POST /webhooks/truto` | Section 9. |

`GET /api/collections` answers this shape. Money is in numbers, `owed`, `overdue` and `score` in the home currency; dates are `YYYY-MM-DD`, reminder times are HubSpot's own ISO text. Customers come sorted by `owed`, largest first.

```
{ today, business, currency (home, or null), summary: { outstanding, overdue, customers },
  ageing: [{ key, label, amount, invoices }], trend: { points: [{ date, amount }], change },
  otherCurrencies: [{ currency, outstanding, invoices }], unconverted: [{ currency, outstanding, invoices }],
  chaseFirst: [customer id], leftOut: [{ email, customers: [name] }], capped: ["QuickBooks invoices", …],
  maxRecords: 1000, remindersMissing, invoicesRead (every invoice read, paid ones too),
  customers: [{ id, name, company, email, phone, currency, balances: [{ currency, owed, overdue }],
    owed, overdue, openInvoices, oldestDue, daysOverdue, tone ("friendly", "firm" or "final"), score,
    reminders: [{ id, text, at }], lastReminder, historyUnavailable,
    contact: { id, name, firstName, email, phone, jobTitle } or null,
    invoices: [{ id, number, summary, balance, total, issuedDate, dueDate, updatedAt, currency,
      exchangeRate, homeBalance, homeTotal, daysOverdue, bucket }] }] }
```

**`/api` answers only on this computer.** Every `/api/*` request whose `Host` is not `127.0.0.1`, `localhost` or `[::1]` (any port) gets 403 `{ error: "Chasewell answers /api only on this computer (127.0.0.1 or localhost).", code: "not_local" }`. A tunnel must reach only `/webhooks/truto`.

The servers listen on `127.0.0.1`, never `0.0.0.0`.

MCP snippets:

- Claude Code: one line per server, `claude mcp add --transport http chasewell-hubspot <url>`.
- Cursor: `{ "mcpServers": { "chasewell-hubspot": { "url": "<url>" } } }`, 2-space JSON.

## 8. Data rules

- **Join by email.** A QuickBooks customer matches the HubSpot contact with the same email, case-insensitive. When two QuickBooks customers share an email, leave both out and list them in `leftOut`, only if they owe money. The screens say: "Left out: A and B. These customers share an email with another QuickBooks customer, so Chasewell can't tell which HubSpot contact is theirs. Give each customer its own email in QuickBooks to include them."
- **Days overdue** count whole days in UTC from the due date to today: negative before the due date, never clamped to 0 (an invoice with no due date has 0). The screens say "12 days overdue" ("1 day overdue"), "Due today" at 0, and "Due in 20 days" ("Due in 1 day") before it.
- **Ageing buckets:** "Not yet due" (0 days or fewer, weight 0), "1–30 days" (1), "31–60 days" (1.5, 60 days included), "60+ days" (61 days and more, 2).
- **A customer's age is their oldest open invoice.** A customer's days overdue are the most days overdue of their open invoices. The answer's `ageing` list is per invoice: each bucket sums the home amounts of the open invoices in it, and `invoices` counts them. On the Overview ageing bar and in the Collections age filter, each customer counts once, in the bucket of that oldest invoice, with everything they owe. So a segment's amount and customer count match the list its click opens.
- **Collections filters:** the 4 age buckets (pick any number; a customer matches when their bucket is one of them), Reminded (has a reminder note) or Not reminded (has none, and its history loaded: a customer with `historyUnavailable` is in neither), and In HubSpot or Not in HubSpot (has a matching contact or not). Filters and the search combine with AND. `/collections?age=<bucket key>` (`current`, `late_1_30`, `late_31_60`, `late_60_plus`) opens the list filtered to that bucket; any other value shows everyone.
- **Chase first:** the 5 customers with the highest score (the sum of balance × weight), then the most days overdue. A customer whose score is 0 (nothing overdue) is never in it, so it can hold fewer than 5, or none.
- **Tone:** up to 30 days overdue "Friendly", up to 60 "Firm", else "Final notice".
- **Reminder email subjects:** "A friendly reminder: {amount} to {company}", "Overdue: {amount} to {company}", "Final notice: {amount} overdue to {company}" ("due" in place of "overdue" when nothing is overdue). {amount} and "Total due" are totalled per currency ("€1,000.00 and $200.00"), never as one sum. The body is these lines, with one blank line between the parts: "Hi {first name, else the customer's name},"; the opening; one line per invoice ("- Invoice #101 for Zirconia crowns (2 units): $1,200.00 (due 3 Nov 2026, 12 days overdue)"; without a summary no " for …"; "1 day"; "(due {date})" when not overdue); "Total due: {amount}"; the ask; then the close, the business name (`BUSINESS_NAME`) and "Accounts team" on three lines with no blank between them. Below, {these} is "this invoice" or "these invoices", and {is} is "is" or "are".
  - Friendly. Opening: "I hope all is well. This is a quick reminder that {these} from {company} {is} still open:". Ask: "If you have already paid, thank you, and please ignore this email. If not, could you let me know when we can expect payment?" Close: "Thank you,".
  - Firm. Opening: "Our records show that {these} from {company} {is} now overdue:". Ask: "Please arrange payment this week, or reply to let me know when it will be paid. If there is a problem with {the invoice, or any of them}, tell me and I will help sort it out." Close: "Kind regards,".
  - Final notice. Opening, one invoice: "This invoice from {company} is now {n} days overdue and still unpaid:" ("1 day") (nothing overdue: "This invoice from {company} is still unpaid:"); several: "These invoices from {company} are still unpaid. The oldest is now {n} days overdue:" (nothing overdue: "These invoices from {company} are still unpaid:"). Ask: "Please pay the full amount within 7 days of this email. If we do not hear from you by then, we will have to pause further orders on your account. If you have already paid, please send me the payment details so I can match it." Close: "Regards,".
- **Trend:** 9 points a week apart (today and the 8 weeks before it), today last. It counts every invoice, paid ones too, of the customers on the list (never of left-out customers who share an email), so today's point equals Outstanding. An invoice counts its total before its `LastUpdatedTime` (its UTC day) and its balance from then; with a missing or unreadable `LastUpdatedTime` it counts its balance on every day, and never fails the page. A future-dated invoice counts from today. The change is today against 30 days ago as a fraction, not rounded (`-0.12` is down 12%; from 3 to 1 it is `-2/3`), or null when nothing was outstanding 30 days ago; the Overview shows it as "Up 12% vs 30 days ago", "Down 12% vs 30 days ago" or "Same as 30 days ago". The trend is an estimate (the sparkline's title says "Estimated from invoice dates"): QuickBooks keeps no paid date, so the last update stands in for it. An invoice edited after it was paid (emailed again, a memo changed) counts as unpaid until the edit, so the past can look higher than it was. It needs no extra Truto call.
- **Bulk remind** goes through the selected customers one at a time, in list order, and writes one note each. It skips a customer with no HubSpot contact ("No HubSpot contact"), a customer whose newest reminder is from today, in UTC ("Already reminded today"), and a customer whose history did not load ("Reminder history unavailable"). It never writes a second note that day.
- **Insight line:** "3 customers hold 58% of what's overdue.", where the count is the fewest customers, largest overdue first, who together hold at least half of it (one customer: "{name} holds 62% of what's overdue."). The start is the first in Chase first's order, then the other overdue customers (highest score first, then the most days overdue), who was not reminded today: "Start with {name}, last reminded 12 days ago." or "never reminded". Customers whose reminder history did not load come last, and are named only when nobody else is left: "Start with {name}, reminder history unavailable." When everyone overdue was reminded today: "Everyone overdue was reminded today." When nothing is overdue: "Nothing is overdue yet." and "{name} is next due." (the customer closest to its due date). With no customers there is no line. The start always names one customer, and an **Open** link after it opens that customer (`/collections?customer=<id>`); "Everyone overdue was reminded today." has no link.
- **Money** in en-US currency format, each amount in its own currency, with that currency's own decimals (from `Intl.NumberFormat`: none for yen, 3 for Kuwaiti dinars). Never add amounts in different currencies together. **Dates** as "11 Dec 2026", in UTC.
- **More than one currency.** The home currency is the currency of the invoices QuickBooks never converts: a currency none of whose invoices (paid ones included) has an `ExchangeRate` other than 1. When none is left, the home currency is unknown, and the totals show as plain numbers. Totals, the ageing bar, the trend, Chase first, the insight line and the order of customers use each invoice's home amount: the amount itself in the home currency, else `HomeBalance` (and `HomeTotalAmt` for the trend), else the amount × `ExchangeRate`. An invoice with none of these is left out of the totals (the server sends its `homeBalance` as null; the pages go by that null, never by `exchangeRate`), and the screens name its customer: "Not in the totals: Riverside Dental Care (£1,325.50). Add an exchange rate to the invoice in QuickBooks to include it." (or "the invoices … them") A customer's own amounts, invoice lines, the reminder email and the note stay in the invoice's currency; a customer with invoices in two currencies shows "€1,000.00 and $200.00" in sentences (the side panel, the email, the toast), and one amount per line in table cells and list rows. Lists are sorted by the home value: a customer's amount cell, when any of its invoices is in another currency, has the customer's whole home value (`owed`, or `overdue` in an overdue column) as one hover title on the cell ("≈ $3,758.40 at QuickBooks' exchange rate."; when some of its invoices have no rate, "≈ $3,758.40 at QuickBooks' exchange rate, leaving out invoices QuickBooks has no exchange rate for."), and a customer with no rate at all (its `owed` is 0) is listed last ("Listed last and not in the totals: QuickBooks has no exchange rate for this customer's invoices."). Under Outstanding the Overview says "Includes €5,040.00 and ¥67,500 in other currencies, at QuickBooks' exchange rates." (with the home currency unknown: "In your home currency, at QuickBooks' exchange rates. Includes €5,040.00 and ¥67,500.") With more than 3 currencies it names the first 2, then "and 2 more".


## 9. Webhooks

- Refuse a body over 1 MB (1,000,000 bytes) with 413 `{ error: "The body is too large" }` before you read it or check its signature: anyone who finds the tunnel's address can post here.
- Read the raw body first. Check `X-Truto-Signature`, which is `format=sha256,v=<signature>`: the signature is the URL-safe Base64 (no padding) of HMAC-SHA256 of the raw body with the webhook secret. Compare in constant time (`timingSafeEqual`). On a mismatch, or with no secret set, answer 401 `{ error: "Invalid signature" }`. Then parse JSON, or answer 400 `{ error: "The body is not JSON" }`. A body that is not an object with a string `id` gets 400 `{ error: "The body is not a Truto event" }`.
- The body is `{ "id": "<event id>", "event": "integrated_account:active", "payload": { "id": "<account id>", "tenant_id": "<tenant>", "integration": { "name": "hubspot", "label": "HubSpot" }, ... } }`, the same account shape as `GET /integrated-account`. The integration names are `hubspot` and `quickbooks`.
- Drop a repeat delivery of the same event `id` (keep the last 500 ids).
- `integrated_account:active` and `:reactivated` set the account Active. `:authentication_error` and `:stale` set it to Reconnect. `:deleted` removes it. An account the store does not have yet is added. Ignore other events, and events for another tenant. Answer 200 `{ result }`, where `result` is `active`, `reconnect`, `removed`, `ignored` or `duplicate`.
- Every signed event, whatever its result, drops the kept collections, so the next read goes to the apps again.
- The store is `.data/accounts.json`, written with mode 0600, and nothing secret: `{ "accounts": { "<account id>": { "id", "integration", "label", "status", "updated_at" } }, "seen_events": ["<the last 500 event ids>"] }`.

## 10. Screens

Dark theme by default. Theme choices: Dark, Light, Match the system, kept in `localStorage` under `chasewell-theme`. `index.html` sets the class before the page draws, so it never flashes.

### Theme tokens (`src/index.css`)

Font: Inter Variable, with `tabular-nums` for money. Radii: 4, 6, 8, 12 px.

| Token | Light | Dark |
|---|---|---|
| background | `#fbfbfa` | `#0b0c0e` |
| card | `#ffffff` | `#111215` |
| popover | `#ffffff` | `#17181c` |
| secondary | `#f4f4f2` | `#17181c` |
| hover | `#eeeeec` | `#1e2025` |
| foreground | `#17181c` | `#ededef` |
| muted-foreground | `#5f636b` | `#a1a4ab` |
| primary | `#007a55` | `#34e2a8` |
| accent | `#daf3e7` | `#0f251d` |
| destructive | `#be2132` | `#f66c6d` |
| border | `rgba(23,24,28,.08)` | `rgba(255,255,255,.07)` |

The four ageing colours go from a calm brown to a strong orange (light: `#a68d76`, `#aa6831`, `#9d4100`, `#6a2107`; dark: `#7b6452`, `#b47f51`, `#f58b4b`, `#ffe161`). Check every text colour against its background at 4.5:1 or more, in both themes, with a test.

Customers have an avatar wherever they are named in a list (Collections rows, the customer sheet, Chase first, the command menu's customers): their initials (the first letter of the first two words, letters and digits only, in capitals; "?" when there is none) on a small rounded tile. The colour is one of 8, the same for a name on every screen: start from 0, for each character (`for (const ch of name)`) take `h = (h * 31 + ch.charCodeAt(0)) >>> 0`, then `h % 8`. The tile is the colour at 16% over the surface (`color-mix(in srgb, <colour> 16%, transparent)`), and the initials are the colour itself (light: `#1a559a`, `#523d9f`, `#972b62`, `#8f3e0b`, `#665200`, `#0c6241`, `#0b5a65`, `#5f503b`; dark: `#7cb8ff`, `#b4a0ff`, `#ff94c6`, `#ffab7a`, `#e3cb62`, `#74dba8`, `#67d3df`, `#c9b89f`). The contrast test checks the initials at 4.5:1 on their tint, on every surface they sit on.

### Layout

- **1024 px and up:** a fixed 232 px sidebar (logo, theme switch, **Jump to…** with ⌘K, the four pages, then **Under the hood** and the workspace at the bottom). The content sits on a raised card, at most 1,120 px wide.
- **Below 1024 px:** a 48 px top bar with the logo, search and a menu button. The menu opens the sidebar as a sheet.
- **Collections' columns follow the table's own width, not the window's** (from 1024 px the sidebar takes room, so the table is narrower at 1024 than at 800). Always shown: the select box (40 px), Owed (112), Days overdue (148) and the row actions (76); the customer's name keeps at least 200 px. The optional columns are kept in this order while they fit: Last reminded (124 px), then Oldest due (116), then Open invoices (84). The first that does not fit is dropped, and every one after it. Before the table is measured, take its width as the window's less 306 px from 1024 px, else less 64 px. Nothing scrolls sideways.
- **375 px:** one column. Buttons with an icon show only the icon (with an accessible name). Touch targets are at least 40 px high. The customer sheet fills the screen.

### Each screen and its states

| Screen | Loading | Empty | Error |
|---|---|---|---|
| Overview | Skeletons in the shape of the numbers | "No one owes you money." / "Every invoice is paid."; with no invoice read at all (`invoicesRead` 0), "No invoices yet." / "Invoices you send in QuickBooks show here." | "Couldn't load your collections." with the message and **Try again**; or **Connect your apps** / **Reconnect your apps** with **Go to Connections** |
| Collections | Skeleton rows | Same as Overview; a search with no match says so | Same as Overview |
| Customer sheet | | "No reminders yet." in the history | A failed reminder shows a toast with the server's message |
| AI agent | Skeletons | "Connect an app first." with **Go to Connections** | Toasts "Couldn't create the MCP servers" / "Couldn't delete the MCP servers" with the message |
| Connections | Skeletons | Each app shows **Connect** | A toast with the message. Closing Truto Link is not an error. |

- **Overview ageing bar:** one segment per bucket, in the ageing colours, with a legend under it. Each legend item (dot and label, then the amount, then "{n} customers") starts under its own segment's left edge, moved right only as far as the item before it needs (16 px apart), and back left only as far as the items after it need, so the last one ends inside the bar. An empty bucket's item sits where the next segment starts. When the items do not fit side by side, or before the bar is laid out, they wrap as a plain row. The page works each segment out from `customers`: the customers the Collections bucket filter would show for it, and the sum of their `owed` (so the bar matches the list it opens). A bucket with nothing in it has no segment. Clicking a segment opens Collections filtered to that bucket (`/collections?age=…`).
- **Collections filters:** a row of chips above the list: "Not yet due", "1–30 days", "31–60 days", "60+ days" (each with its colour dot), then "Reminded", "Not reminded", then "In HubSpot", "Not in HubSpot". A second click on a chip turns it off. A **Clear** button shows while any chip is on. With no match: "No customers match these filters." (or `No customers match "{search}".`) and **Clear filters**. On phones the chips scroll inside their own row, never the page.
- **Mark as reminded** shows the new note in the history at once, and "Reminded today" on the row. Select several rows with X or the checkboxes, then **Remind selected** (bulk remind, section 8). A dialog "Reminders noted" says "{n} noted in HubSpot, {n} skipped, {n} failed." and lists each customer: "Noted in HubSpot", "Skipped: {reason}" or "Failed: {message}".
- **AI agent:** "Read only · HubSpot, QuickBooks Online · Expires in 7 days", naming the connected apps. After **Create MCP servers**: "Each link is shown once. Expires on {date}." and tabs for Claude Code and Cursor, each with a copy button. **Delete MCP servers** asks first: "Delete Chasewell's MCP servers? Agents using them stop working."
- **Connections:** a drawing of Chasewell → Truto → each app; a solid line with moving dots when Active, dashed when not. A list with each app: its name as a heading, its status ("Active", "Needs reconnect", "Not connected", else the account's status with a capital first letter and `_` as spaces, such as "Connecting"), then **Disconnect** whenever the app has an account (whatever its status), then, when it is not Active, **Reconnect** if it needs reconnecting, else **Connect** (a `connecting` account too). **Disconnect** asks first: "Disconnect {App}?" with "Chasewell stops reading it. Your {App} data isn't deleted. You can connect again any time, with the same or a different account." On yes, toast "Disconnected {App}" and read everything again; the keyboard then goes to the row's **Connect**. An error shows a "Couldn't disconnect" toast with the message and **Show details**, and the keyboard goes back to **Disconnect**. While any Connect, Reconnect or Disconnect runs, every one of these buttons is off, so only one Truto Link window opens at a time. On a phone the row's buttons stack on the right. While an app needs reconnecting, every other page shows a banner with **Reconnect**.
- **Truto Link's window** is the SDK's `iframe#truto-link-iframe`. When it opens, give it the keyboard (`focus()` it). The SDK gives it no z-index, so the page's own layers can cover it, and in the dark theme the browser draws it dark. In CSS give it `z-index: 2147483646` and `color-scheme: light`, and render the toaster in `document.body` with `z-index: 2147483647`, so a toast shows above the window.
- **Under the hood** (U): a drawer at the bottom, 40% of the screen high. For the current page's routes (Overview and Collections: `GET /api/collections`, `POST /api/customers/:id/reminders`; AI agent: `GET /api/accounts`, `POST /api/mcp`, `DELETE /api/mcp`; Connections: `GET /api/accounts`, `POST /api/link-token`; other pages none), it shows the newest request of each route, in that order, and its Truto calls: method, path, query, account, status, time, whether it was a retry or idempotent, the record count and one sample record. Hide every value whose key looks secret (token, secret, password, key, signature, authorization, cookie, credential, url, context, code, refresh, bearer) and every text value that holds an MCP URL (an `http` or `https` address with `/mcp/` and a token after it; a Truto path such as `/integrated-account/{id}/mcp/{mcp_server_id}` is not one and stays shown), a `trtmcp_` or `trtlnk_` token, a bearer header ("Bearer " and a value), the API token or the webhook secret (Truto can repeat a token in an error): the whole value becomes `hidden`, never only the secret part. The sample is the first record of a list, or the object. For Truto's own routes it keeps only these fields, and shows each other field as `hidden`: `/integrated-account`: `id`, `tenant_id`, `status`, `integration`, `created_at`, `updated_at`; `/integrated-account/{id}/mcp`: `id`, `name`, `config`, `expires_at`, `created_at`; one MCP server: `id`; `/link-token`: none. The proxy answers pass whole, through the hiding above. The sample is kept short: text over 60 characters is cut to 59 and "…"; an object shows its first 8 fields, then `"…": "N more fields"`; a list its first 3 items, then "… N more"; below 3 levels a list shows as "[N items]" and an object as "{…}". Each request's line counts its calls and the accounts they used: "1 Truto call", "2 Truto calls", "3 connected accounts", or "no connected accounts yet", never "0 connected accounts". A list call says "{n} records on this page" ("1 record"), with ", more on the next" when there is a next cursor.
- **Make this for yourself** (`/make-this-for-yourself`, at the bottom of the sidebar and in ⌘K): "Paste this prompt into your coding agent in an empty folder, with your Truto API key ready.", a **Copy prompt** button ("Copied" after) that copies this whole file, a **Download SETUP.md** link that saves it, and this file shown as formatted text (import it with `?raw`; never run HTML from it). Each `- [ ]` line is a list item with its checkbox. When the browser refuses the clipboard, show the whole file selected in a read-only box labelled "Press ⌘ C to copy the prompt" (Ctrl off a Mac), with the keyboard in it.
- **Collections search** filters on `useDeferredValue` of the box, so typing stays quick on a full list (1,000 customers, the cap). Rows glide to a new order only when there are 50 or fewer.
- **The customer sheet** is `?customer=<id>` on Collections. Opening it from the list adds one step to the browser's history; J and K move to the next customer by replacing that step; closing goes back over it. So Back closes the sheet, and never reopens one you closed. When it closes, however it closes (Esc, the close button or Back, opened by click or keyboard), the keyboard goes back to the row of the customer shown last.

### Exact words and names

The tests find things by these words, so use them as written.

- **Refresh:** Overview and Collections have a **Refresh** button in their header (accessible name "Refresh", icon only on phones, tooltip "Read HubSpot and QuickBooks again"). It calls `collections(true)`. **Try again** on a load error does the same.
- **Sidebar:** the business name, and under it "Dental lab" ("Dental lab · demo" in demo mode).
- **Overview:** the ageing bar is a `nav` named "Ageing"; each segment is a link named "{label}: {amount}, {n} customers" ("1 customer"), for example "60+ days: $12,050.00, 2 customers". The insight's start sentence and the lead are each one piece of text (never split over elements). Section title "Chase first".
- **Collections:** the search box's accessible name is "Search customers" (the "/" hint is hidden from it). The chips are a group named "Filters"; the table is a region named "Customers"; each row has a checkbox named "Select {name}". The last-reminded cell says "Never" when there is no note, and "Unavailable" when the history did not load. While rows are selected, a region named "Selected customers" shows "{n} selected" and **Remind selected**, then "Reminding 1 of 2…" (the count leaves out the customers it skips); while it runs, the row checkboxes and the bar's buttons are off.
- **Customer sheet:** a dialog named after the customer. The tone chips mark the suggested one "· Suggested". **Mark as reminded** has the tooltip "Note the reminder on the HubSpot contact · R" (or the reason it is off: "No HubSpot contact" or "Already reminded today"). On success the toast says "Reminder noted for {customer}" with "On {contact} in HubSpot · {amount}"; on failure "Couldn't note the reminder for {customer}" with the server's message.
- **Connect errors:** a "Couldn't connect" toast with the plain message and **Show details** (then **Hide details**), which shows the raw details, for example "Truto answered 503 to POST /link-token", or for a Truto Link error "{error_type}: {message}" ("invalid_token: Token expired"). Every connect failure except `closed`, a failed link token included, also goes to `console.error('Connect failed:', error)`.
- **AI agent:** example questions "Who should I chase first this week?", "Which invoices are more than 60 days overdue?", then "What does {name} owe, and for what?" for the first in Chase first (else the one who owes most; left out without data). The page reads the collections itself, and while they load a placeholder row holds the third question's place. Section title "Connect your agent".
- **Under the hood:** the drawer is a region named "Under the hood". Each call is a button (its name holds the method and path) that opens "Sample of the answer".
- **Make this for yourself:** an `h1` "Make this for yourself"; **Download SETUP.md** is a link to a `data:text/markdown;charset=utf-8,…` address with `download="SETUP.md"`; the sidebar link and the ⌘K option have the same name.
- **Not found:** any other address shows "Page not found." with a link "Go to Overview".

### Keyboard shortcuts

One list drives the handlers, the tooltips and the shortcut sheet (?), so no shortcut is shown that does not work. Single keys do nothing while typing or while the command menu, the shortcut sheet or a confirmation owns the keyboard; in the customer sheet they work. A focused checkbox, radio or button is not typing. Enter and Space on a focused button, link or checkbox press it, and no shortcut takes them. While Truto Link's window is open, no shortcut works, ⌘K included.

| Keys | Action |
|---|---|
| ⌘K or Ctrl K | Command menu ("Type a command or search…"): actions on the open customer, pages, Create MCP servers, theme, Under the hood, shortcuts, then the "Customers" group last, so a command that matches comes before customers who match. Choosing a customer opens `/collections?customer=<id>`. |
| ? | Show every shortcut |
| J / K | Next / previous customer (no row is current at first: the first J goes to the first row) |
| Enter | Open the customer |
| X | Select the customer |
| / | Search customers |
| R | Mark as reminded, for the current row or the open customer. Does nothing, and sends no request, while the button is off (no HubSpot contact, already reminded today) |
| C | Copy the reminder email ("Subject: {subject}", a blank line, then the body), for the current row or the open customer |
| G then O, C, A or N | Go to Overview, Collections, AI agent, Connections |
| U | Under the hood |
| T | Switch theme |
| Esc | Close |

### Motion

Small and quick: pages fade up 6 px in 160 ms, numbers roll (NumberFlow), lines draw on Connections. Under `prefers-reduced-motion: reduce`, nothing moves: turn off every animation and transition in CSS, and run no GSAP animation.

## 11. Build order, demo mode and tests

1. The Truto client and `test/fake-truto.mjs`, with tests.
2. The server routes, with tests against the stand-in.
3. `scripts/demo.mjs` and the sample data, so `npm run demo` works with no account.
4. The pages, with page tests.
5. Webhooks and Under the hood.

### The stand-in for Truto (`test/fake-truto.mjs`)

A real HTTP server on `127.0.0.1` with a random port. It records every call. It refuses what the real Truto API refuses, and each refusal has a test:

- 401 without `Authorization: Bearer <the test token>`.
- `DELETE /integrated-account/{id}`: 404 "Integrated account not found" for an unknown id or an account in another environment. Another tenant's account in the same environment is deleted, as Truto does.
- `POST /link-token`: 400 with both `tenant_id` and `integrated_account_id`; 400 with neither; 404 for an unknown account.
- Proxy calls: 400 without `integrated_account_id`; 404 for an unknown account; 400 "Method X is not defined for resource Y" for a resource or method the account lacks.
- `POST /integrated-account/{id}/mcp`: 400 without `name`; 400 when `expires_at` is less than 60 seconds ahead; the per-account limit (3) with "Maximum of 3 tokens allowed per integrated account".
- HubSpot note write: 403 `MISSING_SCOPES` without `crm.objects.contacts.write`; 400 without `hs_timestamp`; 400 for an association type other than 202; 400 for an unknown contact.
- The same `Idempotency-Key` on the same path and account answers the first answer again, errors included.
- 429 once on chosen paths, with `Retry-After`, to test the retry. A 429 with `truto_error_code` to test that plan limits are not retried.
- 404 "Not Found" for anything else.

Demo mode starts the stand-in with the sample data and the server with `demo: true`. The sidebar then says "· demo". In the demo, **Disconnect** deletes the app's sample account from the stand-in, and **Connect** calls `POST /api/demo/connect` instead of opening Truto Link: the server puts the app's sample account back in the stand-in.

### Tests to write

- Server: each route above, each error row of section 6, paging until `next_cursor` is null, the caps, the idempotency keys, the `/api` Host check, the webhook signature (good, bad, missing secret, not JSON, repeat), and that no answer or log holds the token or an MCP URL.
- Pages: each screen's states, the shortcuts, bulk remind, Under the hood hiding secrets, and colour contrast in both themes. The pages call the server only through one object, `export const api` in `src/lib/api.ts`, with `accounts()`, `collections(fresh)`, `linkToken(accountId?)`, `disconnect(accountId)`, `demoConnect(integration)`, `markReminded(customerId)`, `createMcp()`, `deleteMcp()` and `underTheHood()`, and `export class ApiError`, made as `new ApiError(status, message, code, details)`. Page tests stub its methods.
- `npm run check:connect` (`scripts/check-connect-window.mjs`): starts the stand-in with no accounts and `startDev` on free ports, opens `/connections` in headless Chromium (playwright-core, with `CHROME` or a Chrome it finds), answers `https://app.truto.one/**` with a plain stand-in page, and clicks the first **Connect**. It passes when the element at the middle of the screen is `#truto-link-iframe`, and a toast shown then is above it, in Dark, Light, and Match the system with the system dark and light.

## 12. Security

- The API token lives only in `.env` and the server's memory. Never send it to the browser, a log, Under the hood, an error message or git.
- MCP URLs work like passwords. Show them once, with `Cache-Control: no-store`. Never store or log them; log at most `https://api.truto.one/mcp/trtmcp_…1a2b`.
- Escape every value from HubSpot or QuickBooks before you show it. React does this; never use `dangerouslySetInnerHTML` on app data.
- `.env`, `.data/` and `dist/` are in `.gitignore`.
- Bind every server to `127.0.0.1`.

## 13. Done when

Check each. The first three need no account; from **With `.env` set** on, use the person's real Truto account:

- [ ] `npm test`, `npm run build` and `npm run lint` pass.
- [ ] `npm run check:connect` passes (it needs Chrome, or `CHROME` set to a Chromium).
- [ ] `npm run demo` opens on `http://127.0.0.1:3000` with sample data and "· demo" in the sidebar.
- [ ] With `.env` set, `npm run dev` starts, and **Connections** shows HubSpot and QuickBooks as not connected.
- [ ] **Connect** opens Truto Link for each app. After connecting, each shows **Active**.
- [ ] **Disconnect** on HubSpot, then **Connect** with a different HubSpot account: **Collections** shows the new account's data.
- [ ] **Overview** shows the totals, ageing, trend and Chase first from the person's own data.
- [ ] **Collections** lists every customer who owes money. J, K, Enter, / and X work.
- [ ] Clicking an **Overview** ageing segment opens **Collections** with that age chip on, and the list's total matches the segment.
- [ ] **Mark as reminded** writes one note on the HubSpot contact. A double click still writes one note. The note shows in the history and in HubSpot.
- [ ] **Remind selected** skips customers reminded today, and says "Skipped: Already reminded today" for each.
- [ ] **Copy the reminder email** copies a subject and body signed with `<YOUR_COMPANY>`.
- [ ] The **Final notice** email states the oldest invoice's real age in days, not a fixed number.
- [ ] **Create MCP servers** shows the Claude Code and Cursor setup. Clicking it again replaces the servers; it does not add more. `claude mcp add …` works, and the agent can read but not write.
- [ ] **Delete MCP servers** removes them.
- [ ] A test webhook signed with the webhook secret (for example `integrated_account:authentication_error` for a connected account) updates that account: **Connections** shows it as **Reconnect** after a reload. The same body with a wrong signature gets 401 and changes nothing.
- [ ] With the webhook set up, deleting an account in Truto shows that app as not connected on **Connections** after a reload.
- [ ] A request to `/api/accounts` through the tunnel gets 403.
- [ ] A wrong token in `.env` shows "Truto answered 401" on the page.
- [ ] At 375 px and 800 px wide, nothing scrolls sideways, in both themes.
- [ ] `git status` shows no `.env` and no `.data/`.
