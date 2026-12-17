# Slack teammate

An AI teammate in Slack. People mention it in a channel, and it does real work across the team's tools. Connect Slack, Jira or Linear, and Google Drive with [Truto](https://truto.one), and it answers:

- "@teammate what's blocking the launch?": it reads the open blockers in Jira or Linear.
- "@teammate file a bug from this thread": it writes up the bug from the thread, and files it after a person presses Confirm.
- "@teammate find the pricing doc": it searches Google Drive and reads the doc.
- "@teammate summarise this thread": it reads the thread and sums it up.

It is Claude with tools over those apps. **Nothing is written to any app without a Confirm**: an issue, and the teammate's own reply in Slack, wait on the Activity page until the person who runs the teammate confirms them. The Activity page also logs what the teammate read and did. The Chat page asks the same questions as Slack.

It uses Truto's Proxy API only, so it runs on Truto's Free plan (mind the call count: see "What it costs"). The pages talk only to the teammate's own server. Only the server holds the Truto API token and the Anthropic key. The pages are plain on purpose: the plumbing is done, the design comes later.

## Try it with sample data

Node.js 22.12 or later:

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A stand-in for Truto serves a made-up product team: Slack threads in #launch, #eng and #design, 50 Jira issues and 30 Google Drive docs. No Truto account, Slack or AI key is needed, and nothing is sent anywhere. Without an AI key the teammate answers the four examples with canned answers.

A moment after it starts, Priya asks the teammate in #launch "what's blocking the launch?". Within 15 seconds its reply waits on the Activity page for your Confirm. On the Chat page, pick a thread and try the examples. On the Connections page, Disconnect removes a sample app and Connect puts it back.

Set `PORT` and `API_PORT` when 3000 or 3001 is in use.

## Use your own accounts

1. In the [Truto dashboard](https://app.truto.one), install the Slack, Jira (or Linear) and Google Drive integrations, and make an API token (Settings → API tokens).
2. Make a Slack app for your workspace with these bot scopes: `channels:read`, `channels:history`, `groups:read` and `groups:history` (for private channels), `chat:write` and `users:read`. Use it in Truto's Slack integration.
3. Invite the app to each channel it should listen in (`/invite @your-app`).
4. Copy `.env.example` to `.env`. Fill in `TRUTO_API_TOKEN`, `ANTHROPIC_API_KEY` and `SLACK_CHANNELS`. Never commit `.env`.
5. `npm run dev`, open http://127.0.0.1:3000, and connect each app on the Connections page (Truto Link opens).

`npm run build` then `npm start` serves the built pages and the server on one port.

## How it listens

Truto's Proxy API has no Slack events, so the teammate polls. Every `SLACK_POLL_SECONDS` (default 60) it reads the new messages in each channel of `SLACK_CHANNELS`. It reads the replies only of threads that changed since the last poll. A mention of the teammate, as a new message or as a reply in a thread, is a question.

- **Only the channels you list.** There is no "all channels" setting, because each channel costs calls on every poll.
- **The thread window.** A reply in a thread whose first message is older than `SLACK_THREAD_DAYS` (default 7, at most 30) is not seen. Older threads cost a read on every poll, so the window keeps the count down.
- **Answers wait for a Confirm.** The teammate's reply is a write to Slack, so it waits on the Activity page too. When the answer also files an issue, the reply says "Waiting for the person who runs the teammate to confirm" with a link to that issue on the Activity page. Set `PUBLIC_URL` to the address where that person opens the pages.

### Slack's limits

- `SLACK_APP_MODE=internal` (the default) is an app for your own workspace. Slack lets it read about 50 times a minute.
- `SLACK_APP_MODE=distributed` is an app that other workspaces install, outside the Slack Marketplace. Since 29 May 2025, Slack lets such an app read history and replies once a minute, 15 messages at a time. The teammate then reads one channel or thread a minute, and the Connections page says how long answers take. A mention in a thread is answered from the thread's first message and the new replies only. Each read of a channel gets its 15 newest top-level messages, so it sees only the threads among them, even inside `SLACK_THREAD_DAYS`. A thread with more than 15 new replies is read 15 at a time, a minute apart.

When Slack says "too many reads", the teammate waits as long as Slack asks, then goes on where it stopped.

## What it costs

Each poll is one Truto call for each channel (one more for each further page, when a channel has many messages in the thread window), plus one for each thread with new replies. The Connections page and the start-up line show the count.

| Channels | Every | Truto calls a day | A month |
| --- | --- | --- | --- |
| 2 | 60 s | about 2,880 | about 86,400 |
| 2 | 300 s | about 576 | about 17,280 |
| 1 | 120 s | about 720 | about 21,600 |

Truto's Free plan includes 25,000 calls a month, so 2 channels every 60 seconds needs a paid plan. On the Free plan, listen in fewer channels or poll less often. When Truto answers that the plan's limit is reached, the teammate stops listening and the Connections page says why, with "Start listening again".

Each question to Claude also costs Anthropic tokens: one request for each step, and at most 10 steps for an answer.

## Where bugs are filed

- Jira when Jira is connected, also when Linear is connected too. Set `TRACKER=linear` to file in Linear instead.
- Jira: in `JIRA_PROJECT_KEY`, else in the first project. As a Bug where the project has that type, else as a Task.
- Linear: in the team `LINEAR_TEAM_KEY`, else in the first team.

The Connections page says where bugs are filed. A wrong key shows one sentence there, and in the chat when you file.

## When something is wrong

Each problem shows one plain sentence, on the page or in the chat:

- Nothing connected, or only one app: the teammate says what to connect for that question.
- Truto refuses the token (401), the plan's limit or add-on (402), too many calls (429, retried after the time Truto gives), or Truto is down (500).
- An app is signed out: Reconnect on the Connections page.
- Claude refuses the key, is overloaded, or is down. The next question works again.
- A question it can't answer: it says so, and does not guess.

Disconnecting an app cancels what waits to be written to it, and the Activity log says so.

A confirmed write that fails can be confirmed again. Truto keeps an answer for 24 hours under each write's idempotency key, so a write whose answer never came is sent with the same key and lands once.

## For developers

- `server/`: the Hono server. `truto.mjs` is the Truto client (paging, 429 retry, plain errors). `apps/` holds the calls for each app. `brain.mjs` is the conversation with Claude. `tools.mjs` holds its tools. `listener.mjs` polls Slack. `actions.mjs` holds the writes that wait for a Confirm.
- `src/`: the React pages. The data is in `lib/hooks.ts`, and the components stay thin.
- The data file (`DATA_FILE`, default `.data/teammate.json`, readable only by your user) keeps each conversation with Claude, including what the teammate read for it: Slack threads, issues and doc text. It never keeps a token or a key.
- `test/`: stand-ins for Truto and Anthropic that refuse what the real APIs refuse, each with a test, and the server's tests. `npm test` runs them and the pages' tests.

Not yet checked against the live services:

- The names of the Slack resources in Truto's Slack integration (`conversations`, `conversation-history`, `conversation-replies`, `chat`, `me`, `users`), and the Google Drive export resource.
- Whether Linear's GraphQL endpoint honours Truto's idempotency key for `issueCreate`. The teammate sends it, but does not repeat an `issueCreate` whose answer never came.
