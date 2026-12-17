# Meeting notes to CRM

After each sales call, Claude writes the notes and proposes the CRM fields reps hate to fill in. You tick the changes you want, and the app writes only those to HubSpot or Salesforce.

- **Meetings**: the past 7 days of your Google Calendar, each matched to a deal.
- **Meeting**: paste or upload the transcript (or pick a sample call), then "Write summary". You get a summary, next steps, risks, and a checklist of CRM changes with the value now, the value proposed and a quote from the call. "Apply selected" writes the ticked ones.
- **Connections**: connect Google Calendar, plus HubSpot or Salesforce, with Truto Link.

Plain screens on purpose: this is the plumbing, ready for your own design. Hono, React, Vite and Tailwind. Truto's Proxy API only, so it runs on Truto's Free plan.

## Try it with sample data

No Truto account and no Anthropic key needed. Node.js 22.12 or later.

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A local stand-in answers for Truto (a week of meetings, matching HubSpot deals) and for Claude (ready-made summaries of 5 sample calls). Nothing is written to a real app. `DEMO_CRM=salesforce npm run demo` uses Salesforce sample data instead.

## Run it on your own accounts

1. In the Truto dashboard, add the Google Calendar integration and HubSpot or Salesforce. Copy an API token (Settings → API tokens).
2. `cp .env.example .env`, then fill in `TRUTO_API_TOKEN` and `ANTHROPIC_API_KEY`.
3. `npm run dev`, open http://127.0.0.1:3000, and connect your apps on the Connections page.

For a built version: `npm run build && npm start`.

Only the app's server holds the Truto token and the Anthropic key. The browser never sees them, and the app never logs them.

## How it works

- **Meetings** come from `GET /proxy/events` (Google Calendar). Meetings with someone outside your email domain are kept.
- **Deals** come from the CRM: HubSpot `deals`, `contacts` and `pipelines`; Salesforce SOQL through `query`. A meeting matches a deal through an attendee who is a contact of the deal, else through the email domain of the deal's company. You can pick another deal.
- **The summary** is one call to Claude with a JSON schema. The server checks each proposed change: the stage must be in the deal's pipeline, the date must be real, and the quote must be in the transcript. Anything else is left out, with the reason.
- **Apply selected** reads the deal again and skips a field that changed in the CRM since the summary. Each write carries an `Idempotency-Key`, so a retry never writes twice.
- **Errors**: each failure shows one plain sentence, with the raw answer behind "Show details". Truto's 429 waits for Retry-After; a 402 or a plan limit says to check your plan.

| Folder | What is in it |
| --- | --- |
| `server/` | The API the pages call: the Truto client, Calendar and CRM adapters, matching, Claude, the checks and Apply. |
| `src/` | The pages. Data is fetched in `src/lib/hooks.ts`; the components only render. |
| `test/` | Stand-ins for Truto and Claude that refuse what the real ones refuse, the sample data, and the tests. |

## Tests

```sh
npm test        # server and pages
npm run build
npm run lint
```
