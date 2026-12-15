# Demo CRM and HR API

A fake CRM and HR app with made-up data, and the files that connect it to [Truto](https://truto.one) as two integrations, Demo CRM and Demo HR. It is not an app that calls Truto: it plays the part of a vendor's API.

Use it to:

- try Truto's unified CRM and HRIS APIs, and Truto MCP servers, on data where nothing is real;
- see how to bring your own API to Truto as an integration: an API key sign-in, cursor pagination, resources, and unified mappings, all as config.

## The data

| API | Resources |
| --- | --- |
| CRM (`/crm/v1/...`) | 6 users, 30 companies, 120 contacts, 60 deals, 100 notes |
| HR (`/hr/v1/...`) | 8 departments, 80 employees, 60 time off requests |

Every record is made up and built from a fixed seed. Dates are counted from today (UTC), so open deals close in the coming months and time off spans the weeks around today, whatever day you call it. The API is read-only: GET only, every other method answers 405.

## Run it

Node.js 22.12 or later. Nothing to install.

```sh
npm run demo   # starts the API on 127.0.0.1 with a local key and makes a few calls
npm test
```

To run it yourself, copy `.env.example` to `.env`, set `DEMO_API_KEY`, then `npm start` (127.0.0.1:8787). Call it with `Authorization: Bearer <your key>`:

```sh
curl -H "Authorization: Bearer $DEMO_API_KEY" "http://127.0.0.1:8787/crm/v1/contacts?limit=5"
```

`GET /openapi.json` describes every path, filter and field, and needs no key.

## Put it on Cloudflare

It runs as a Cloudflare Worker with no other services.

```sh
npx wrangler@4 secret put DEMO_API_KEY   # pick a long random key
npm run deploy
```

## Connect it to Truto

`truto/` holds two integration files and their unified mapping files:

- `demo-crm.json` and `demo-crm.crm.mappings.json`: the CRM resources, mapped to the unified CRM model (accounts, contacts, opportunities, notes, users).
- `demo-hr.json` and `demo-hr.hris.mappings.json`: the HR resources, mapped to the unified HRIS model (employees, groups, time off requests).

Load them with the Truto CLI (`truto`), with an API token of your own environment. The mapping files write to your environment, not to Truto's shared mappings. Before you apply one, install the unified model in your environment and set the file's `environment_unified_model_id` to its id (`truto env-unified-models list`).

```sh
truto integrations apply truto/demo-crm.json
truto unified-mappings apply truto/demo-crm.crm.mappings.json --target env
```

Then connect an account with the API's address and your key, and call it through Truto's unified, proxy or MCP APIs. The integration files mark every method read-only, so a Truto MCP server for these accounts offers only list and get tools.

The files are built from the same resource list the API serves (`src/openapi.mjs`). After you change the API, run `npm run truto-files`; `npm test` fails while they are out of date.
