# HR helpdesk

An HR helpdesk agent. Staff ask about leave, pay and policy. Connect BambooHR and Google Drive with [Truto](https://truto.one), and the helpdesk:

- answers "how many leave days do I have left?" from the asker's own time-off balances in BambooHR;
- answers policy questions from the handbook in Google Drive, with a link to the policy it used;
- sends what it can't settle to the HR inbox: every question about pay, and questions no policy covers;
- says no to questions about a colleague's records;
- only reads: it never writes to BambooHR or Drive.

It uses Truto's Proxy API only, so it runs on Truto's Free plan. Claude (`claude-opus-5-5`) writes the answers. The pages talk only to the helpdesk's own server, and only the server holds your Truto API token and Anthropic API key. The pages are plain on purpose: the plumbing is done, the design is yours.

## Try it with sample data

Node.js 22.12 or later:

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A stand-in for Truto serves a made-up company: 40 employees in BambooHR and 10 policy docs in Drive. Canned answers stand in for Claude, so no account, token or key is needed. Pick who is asking, then try the example questions. On the Connections page, Disconnect removes a sample app and Connect puts it back.

## Use your own accounts

1. In the [Truto dashboard](https://app.truto.one), install the BambooHR and Google Drive integrations, and make an API token (Settings → API tokens).
2. In Google Drive, put the policy docs (Google Docs) in a folder named `Handbook`, or set `HANDBOOK_FOLDER_ID` to the folder's id.
3. Get an Anthropic API key from the [Anthropic Console](https://console.anthropic.com).
4. Copy `.env.example` to `.env` and fill in `TRUTO_API_TOKEN` and `ANTHROPIC_API_KEY`. Never commit `.env`.
5. `npm run dev`, open http://127.0.0.1:3000, and connect each app on the Connections page (Truto Link opens). Drive asks for read-only access.

For a built copy: `npm run build`, then `npm start`.

The sample has no sign-in: "Asking as" picks the employee. It answers only on your own computer. Before you put it in front of staff, add your own sign-in and take the asker from it.

## How it answers

1. A question about pay (salary, paycheck, wages, bonus, tax and so on, as whole words) goes to the HR inbox at once and never reaches Claude. "When is payday?", "Is parental leave paid?" and "Does the company pay for a taxi?" are policy, so the handbook answers them, unless they also name an amount or a mistake, or say the pay didn't come ("I wasn't paid for my holiday").
2. A question that names a colleague (full name, or first name as a whole word) gets a plain no, before anything is read. The asker's own name is fine, and a first name that is also a common word or a month (Will, May) only counts as part of a full name.
3. Otherwise Claude answers with three tools: `my_time_off` (the asker's own balances; it takes no employee id), `search_handbook`, and `hand_to_hr` for questions no policy covers or when the asker wants a person.

| App | Truto Proxy resources | What it reads |
| --- | --- | --- |
| BambooHR | `employees`, `time_off_balances` | The directory (name and job title reach the page), and the asker's own balances as of today |
| Google Drive | `files`, `file_exports` | The Google Docs in the handbook folder, as plain text |

The HR inbox is kept in `.data/inbox.json` (readable by you only).

## Why BambooHR first

BambooHR connects with an API key, so there is no OAuth app to register before the first try. Truto's docs cover its employee and time-off resources, and its keys don't expire, unlike Rippling's tokens. Another HR system (Gusto, Rippling) is one more file in `server/hr/` with the same three reads (`listEmployees`, `getEmployee`, `getMyTimeOff`), and one more row in `HR_ADAPTERS` in `server/hr/index.mjs`.

## When something goes wrong

Each failure gets one plain sentence: an app not connected or signed out, missing Drive access, no handbook folder or an empty one, a busy or slow app, a missing AI key, or a Truto app with no sign-in set up. Truto's own words are behind "Show details". Logs hold the kind of call and its status only: no names, questions, balances, tokens or keys.

## Tests

```sh
npm test        # the server, the stand-ins for Truto and Claude (node --test), then the pages (Vitest)
npm run build   # type check and build
npm run lint
```

`test/fake-truto.mjs` refuses what Truto, BambooHR and Google refuse, with a test for each refusal in `test/fake-truto.test.mjs`. `test/privacy.test.mjs` checks that logs and answers hold no secrets or employee data.

## Files

- `server/`: the helpdesk's server (Hono). `truto.mjs` is the Truto client. `hr/bamboohr.mjs` and `handbook.mjs` read each app. `rules.mjs` holds the pay and colleague rules. `assistant.mjs` is the Claude agent, and `cannedAssistant.mjs` its demo stand-in. `inbox.mjs` is the HR inbox.
- `src/`: the pages (React, Vite, Tailwind). `lib/hooks.ts` holds all data fetching.
- `test/`: the stand-ins, the sample data and the tests.
