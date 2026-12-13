# Customer MCP server with Truto (Node.js)

Give an AI agent (Claude, Cursor, ChatGPT or any MCP client) read-only access to one customer's connected app (their CRM, help desk, HR or accounting system) through a short-lived [Truto MCP server](https://truto.one/docs/guides/integrated-accounts/mcp-servers). Use it as a starting point when your product lets customers "connect their tools to your AI agent". Coding agents: read [AGENTS.md](./AGENTS.md) first.

## Try it in one minute

Needs Node.js 22.12 or later.

```bash
npm install
npm run demo
```

The demo starts a local stand-in for the Truto API with a sample CRM. It creates a read-only MCP server, connects to it with the official MCP SDK the way an agent does, lists the tools, calls one, prints the setup for Claude Code and Cursor, and deletes the server.

## Run it on a real connected account

1. Sign up at [app.truto.one](https://app.truto.one), install an integration (for example HubSpot) and connect a test account. [Getting started](https://truto.one/docs/getting-started) shows each step.
2. Create an API token in the dashboard, under Settings → API tokens.
3. Copy `.env.example` to `.env` and fill in `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` (the connected account's id).
4. Run it:

```bash
npm start                        # create a read-only MCP server for 60 minutes, try it, print the client setup
npm start -- --delete <id>       # turn it off before it expires
```

Then paste the printed `claude mcp add …` line in your terminal, or the JSON into `.cursor/mcp.json`, and ask the agent about the account's data. The script prints a few records from the account to show the server works, so use a test account.

### Keep the URL secret

The MCP server URL holds its own credential: anyone with it can read the account's data until it expires. The script:

- asks only for read tools (`config.methods: ["read"]`), so the agent cannot change data;
- sets `expires_at`, 60 minutes by default (`MCP_EXPIRES_IN_MINUTES` changes it, 2 or more: Truto refuses an expiry 60 seconds or less ahead);
- prints the URL only inside the client setup, never in a log line;
- prints the command that deletes the server.

Do not commit the setup it prints. In your product, create one MCP server per customer account, store the URL as a secret, and delete it when the customer disconnects.

### Plan

MCP servers work on the Free plan. Their tools are the integration's own methods, so they need no unified API add-on. Each connected account holds a limited number of MCP servers (3 on the Free plan); when it is full, Truto answers `400` with "Maximum of … tokens allowed per integrated account". Delete the ones you no longer use.

## What it shows

| Step | Truto call |
| --- | --- |
| Create a read-only MCP server that expires | `POST /integrated-account/:id/mcp` with `name`, `config.methods: ["read"]`, `expires_at` |
| Connect, list tools, call one | The MCP SDK's `StreamableHTTPClientTransport` on the returned `url` |
| Delete it | `DELETE /integrated-account/:id/mcp/:mcpServerId` |
| After expiry or delete | The URL answers `404` "MCP Token not found or expired." |

## Files

- `src/truto.mjs`: a small Truto API client (token, retry, errors).
- `src/mcp.mjs`: create, try, print the setup, delete.
- `stand-in/truto.mjs`: the local stand-in for the Truto API and its MCP endpoint, used by the demo and the tests. It refuses what the real API refuses.
- `test/`: `npm test` runs the tests with Node's own test runner.

## Learn more

- [MCP servers in Truto](https://truto.one/docs/guides/integrated-accounts/mcp-servers)
- [Truto docs for agents](https://truto.one/docs/llms.txt)
