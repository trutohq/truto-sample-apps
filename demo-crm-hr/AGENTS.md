# AGENTS.md: demo-crm-hr

This folder is not an app that calls Truto. It is a fake vendor API, a small CRM and HR app with made-up data, plus the Truto integration files that connect it to Truto. Use it to try Truto's unified CRM and HRIS APIs and MCP servers against data you control, or as a worked example of bringing your own API to Truto as an integration.

## What is here

- `src/worker.mjs`: the API, a Cloudflare Worker with no dependencies. `src/node-server.mjs` runs the same code on Node on 127.0.0.1.
- `src/data.mjs`: the made-up data, built from a fixed seed. Dates are relative to the current UTC day, so the data always looks current and needs no database or reset job.
- `src/openapi.mjs`: the resource list and record schemas. The API, its OpenAPI document (`GET /openapi.json`) and the Truto files are all built from it.
- `src/truto-files.mjs`: builds the Truto integration files and unified mapping files. `npm run truto-files` writes them to `truto/`.

## Run and test

- Node.js 22.12 or later. `npm install` once before `npm test`: the tests need JSONata (a dev dependency). The API has no dependencies.
- `npm run demo`: starts the API on 127.0.0.1 with a local key and makes a few calls.
- `npm test`: Node's test runner. Run it after every change. `test/mappings.test.mjs` runs every unified mapping over the API's records with JSONata 2.2.1 and checks the output against Truto's models in `test/fixtures/unified-models.json`, and sends every mapped query to the API.
- Mappings use standard JSONata only, no Truto `$` functions, so the test runs them as Truto does.
- `npm start`: runs the API on 127.0.0.1:8787 with `DEMO_API_KEY` from `.env`.

## How the API behaves

- Read-only. Every method other than GET answers 405 with `Allow: GET`.
- `Authorization: Bearer <DEMO_API_KEY>` on every path except `/` and `/openapi.json`. A missing or wrong key answers 401. A server with no key set answers 503.
- Lists answer `{ data, next_cursor }`. `limit` is 1 to 100 (default 25); pass `next_cursor` back as `cursor` until it is null.
- An unknown or repeated query parameter, or a bad `limit`, `cursor` or filter value, answers 400. It never drops a filter it does not know.
- Errors answer `{ error: { code, message } }`.

## Rules for changes

- Keep the data made up: names from the lists in `src/data.mjs`, emails on `.example` domains, no real people or companies.
- Keep it read-only. The public demo depends on it.
- When you add a resource, field or filter, change `src/openapi.mjs`, then run `npm run truto-files` and commit `truto/`. A test fails when `truto/` is out of date.
- A new mapping must give values the unified model accepts (its enums and types).
- Never commit `.env` or a key.
