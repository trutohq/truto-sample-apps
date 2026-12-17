# AI recruiter

A screening helper for a recruiter. Connect Ashby and Google Calendar with [Truto](https://truto.one), and the app:

- lists your open jobs and each job's active applicants;
- scores each applicant against the job's must-haves with Claude, with a reason for each must-have and a suggestion: Advance, Maybe or Reject;
- ranks the applicants by score, so you read the strongest first;
- suggests interview times when everyone on the job's hiring team is free;
- moves an applicant to the next stage, or adds a note in Ashby, only when you click.

The recruiter decides. The app never rejects, archives or emails a candidate. It uses Truto's Proxy API only, so it runs on Truto's Free plan. The pages talk only to the app's own server, and only the server holds the Truto API token and the Anthropic API key. The pages are plain on purpose: the plumbing is done, the design is yours.

## Try it with sample data

Node.js 22.12 or later:

```sh
npm install
npm run demo
```

Open http://127.0.0.1:3000. A stand-in for Truto serves a made-up Ashby team (3 open jobs, about 60 applicants) and the interviewers' calendars. No account, token or AI key is needed. Scores come from a simple keyword match (the page says "Scores by the sample scorer"), even when `ANTHROPIC_API_KEY` is set, and the demo refuses every call that leaves 127.0.0.1, so it never sends anything. The demo's clock starts on a fixed sample day, so the sample calendars line up.

## Use your own accounts

1. In the [Truto dashboard](https://app.truto.one), install the Ashby and Google Calendar integrations, and make an API token (Settings → API tokens).
2. Copy `.env.example` to `.env`. Paste the token into `TRUTO_API_TOKEN` and your Anthropic API key into `ANTHROPIC_API_KEY`. Never commit `.env`.
3. `npm run dev`, open http://127.0.0.1:3000, and connect each app on the Connections page (Truto Link opens).
4. Open a job, write its must-haves (one per line), and press Score.

Without `ANTHROPIC_API_KEY`, the app scores with the keyword match and says so on screen. For a built copy: `npm run build`, then `npm start`.

### What each app needs

- **Ashby:** an API key with these module permissions: Jobs read (`jobsRead`), Candidates read (`candidatesRead`), Interviews read (`interviewsRead`), and Candidates write (`candidatesWrite`, for Advance and Add note). A missing one shows as a plain message that names it.
- **Google Calendar:** the person who connects must see each interviewer's calendar. "See only free/busy" sharing is enough when Truto's Google Calendar integration has the `free_busy` resource. Without it, the app reads events instead, which needs "See all event details". A calendar the app can't read is left out of the times, and the page says whose.

## How scoring works

For each must-have, Claude answers one of four results, with a short reason: **Met**, **Partly**, **Not met**, or **Not shown** (the profile says nothing about it). Everything after that is code, so the same results always give the same score and rank:

- Score = (2 × met + 1 × partly) ÷ (2 × number of must-haves), × 10, rounded.
- **Advance** when every must-have is met or partly met and the score is 7 or more.
- **Reject** when more than half of the must-haves are clearly not met.
- **Maybe** for everything else.

"Not shown" adds nothing to the score, but it never counts as "Not met": missing information alone never gives Reject. When the profile shows nothing for any must-have, the app gives no number: it says **Not enough to score** and ranks the applicant after everyone who has a score. A suggestion is only a suggestion. The app has no Reject button.

Scores are kept per applicant. **Score applicants** on a job's page scores only the applicants who have no score for the job's current must-haves; after you change the must-haves, it scores everyone again. It does not look for changed profiles, since that takes two more Ashby reads per applicant. To pick up a changed profile, press **Score again** on the applicant's page. An applicant marked **Check by hand** has no Score again button: they are scored again only after the job's must-haves change.

## What Claude never sees

Protected traits are taken out before Claude is called, so two applicants who differ only in them send the same text. The tests check this for each trait.

Left out whole: name, email addresses, phone numbers, links, photo, location, source and school. Sent: the job title, the must-haves, the applicant's current position and company, their tags and their notes in Ashby.

In what is sent, the app removes the applicant's name, emails, phone numbers, links, years, pronouns and titles (Mr, Ms…). It also removes the whole clause that mentions any of these:

- gender and gender identity, including partners and siblings (boyfriend, sister);
- age, birth year, graduation and degree years, "over 50", "recent college grad";
- marital and family status, grandparents, pregnancy, maternity and parental leave;
- race, colour and ethnicity;
- religion, including religious dress (headscarf);
- national origin and citizenship, including visa, sponsorship and "a Chinese national";
- disability and health (for example a wheelchair);
- sexual orientation;
- veteran and military status.

Work words that only look like traits stay: white-box and black-box testing, black hat, whiteboard, Temple University, "over 50 services". Words for nationality ("Spanish") stay too, since they also name languages a job may ask for.

The applicant's name goes first, before the rules above. Accents are taken off all text first ("José" reads "Jose", "Łukasz" reads "Lukasz"), then the full name goes as one piece, written as in the record (with its capitals as there, or all in capitals; one space, hyphen or apostrophe between its parts; a dot only after an initial; a comma only after the surname when it comes first), in either order and any spelling ("José García", "Jose Garcia", "Garcia, Jose", "J. R. Smith", "Sean O'Brien", "Mueller" for "Müller"). A part of the name alone is never removed, since "Will", "No" or "Faith" can be ordinary words and removing them would change what a note says. When the profile still uses a part of the name (a first name alone, "Mr Chen", or a word that is also the name, such as "No Kubernetes" for Ji-ho No), the app does not score that applicant and shows **Check by hand** instead. They are listed after the scored applicants. When a part of the name is a word that turns evidence around ("No", "Not", "Never", "Lacks", "Little", "Will" and a few more), the applicant is checked by hand as soon as the name appears in the profile at all, since that word may belong to the sentence after it. So every applicant either sends the same text any other name would, or is checked by hand.

Claude's instructions also tell it to ignore any trait that gets through, and to judge only the must-haves.

## How it reads Ashby and the calendars

All through Truto's Proxy API (`/proxy/{resource}?integrated_account_id=…`), following `next_cursor` to the end of each list:

- Jobs: `jobs` with status Open. The interviewers are the job's hiring team.
- Applicants: `applications` for the job, status Active, at most 2,000 per job. The page says when a job has more.
- Stages: `interview_stages` for the plan of the application's current stage, which can differ from the job's default plan. Advance moves to the next stage of that plan, never to an Archived stage.
- Candidate and notes: `candidates` and `candidate_notes`.
- Writes, only on a click: `applications/change_stage` (Advance) and `candidate_notes` (Add note, with notifications off). Each write has an idempotency key, so a double click writes once. For a note, the key is per press of Save: pressing Save again after an error sends the same press, and a second note with the same text is a second note.
- Busy times: Google Calendar's `free_busy`, or `events` per interviewer when there is no `free_busy`. Only start and end times are kept, never a title or attendee.

Truto's 429 answers are retried after the wait Truto gives. Other errors show one plain sentence on the page, with the details a click away.

## When something goes wrong

Each page says in one sentence what happened and what to do: nothing connected, a job with no applicants, a Truto token that is wrong (401), a plan limit (402), too many calls (429), Truto or Ashby down (500 and up), an Ashby key without a permission, a calendar the app can't read, and a scoring call that fails (a wrong AI key, or an answer that can't be used). One applicant whose scoring fails is listed as "Not scored"; the others keep their scores.

## Add Greenhouse or Lever

`server/ats/index.mjs` describes the calls an ATS module answers (list jobs, stages, applications, candidate, notes, change stage, add note). Ashby's is `server/ats/ashby.mjs`. Write one for Truto's `greenhouse` (Harvest API) or `lever` integration with the same calls, then add it to `ATS_PROVIDERS`. The pages and the scoring stay as they are.

## Not yet checked against a live account

The tests run against a stand-in for Truto that refuses what Truto and Ashby refuse. These points still need one check with real accounts:

- how Truto passes on Ashby's list filters and Ashby's `success: false` answers;
- the shape of Google Calendar's `free_busy` answer through Truto, with a calendar shared as free/busy only;
- that Ashby's job answer holds the hiring team;
- one real scoring call to Claude.

## Tests

```sh
npm test        # the server (node --test) and the pages (Vitest)
npm run build   # type check and build
npm run lint
```

The tests never call Truto, Ashby, Google or Anthropic: every call goes to the stand-in, and anything else is refused.

## Files

- `server/`: the app's server (Hono). `app.mjs` has the routes, `truto.mjs` the Truto client, `ats/` the Ashby calls, `calendar.mjs` and `slots.mjs` the interview times, `redact.mjs` and `scoring.mjs` the scoring.
- `src/`: the pages (React, Vite, Tailwind). Data lives in `src/lib/hooks.ts`; the pages only show it.
- `test/`: the stand-in for Truto (`fake-truto.mjs`), the sample data (`seed.mjs`) and the tests.
- `scripts/`: `npm run demo` and `npm run dev`.

The app keeps its scores and must-haves in `.data/recruiter.json` (readable by you only). It holds no names or emails. Disconnecting an app removes what the app read from it.
