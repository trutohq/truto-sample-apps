# AGENTS.md: customer-mcp-server

A Node.js example that creates a read-only, expiring Truto MCP server for one connected account, connects to it with `@modelcontextprotocol/sdk`, and prints the setup for Claude Code and Cursor. Copy its patterns when a product gives an AI agent access to its customers' apps.

## Run and test

- Node.js 22.12 or later, then `npm install`.
- `npm run demo`: runs everything against `stand-in/truto.mjs`, a local stand-in for api.truto.one and its MCP endpoint on 127.0.0.1. Needs no token.
- `npm test`: Node's test runner, against the stand-in. Run it after every change.
- `npm start`: calls the real api.truto.one with `TRUTO_API_TOKEN` and `TRUTO_INTEGRATED_ACCOUNT_ID` from `.env`.

## How the Truto API works here

- Base URL `https://api.truto.one`, header `Authorization: Bearer <API token>` for the REST calls.
- `POST /integrated-account/:id/mcp` with `{ name, config: { methods: ["read"] }, expires_at }` answers the new server with its `id` and `url` (`https://api.truto.one/mcp/<token>`). `config.methods` limits the tools: `read` means list and get.
- The MCP endpoint takes its credential from the URL, not a header. It is a stateless Streamable HTTP server: one JSON-RPC message per POST.
- `DELETE /integrated-account/:id/mcp/:mcpServerId` turns a server off. An expired or deleted URL answers 404 "MCP Token not found or expired.".
- MCP servers work on the Free plan. Each account holds a limited number (3 on Free); a full account answers 400.
- Docs: https://truto.one/docs/guides/integrated-accounts/mcp-servers and https://truto.one/docs/llms.txt

## Rules for changes

- The MCP URL is a secret. Never log it, never put it in an error message, never commit it. Print it only inside the client setup (`clientSetup()`); a test checks this.
- Keep servers read-only and expiring unless the person asks otherwise, and keep the delete step.
- When you add a Truto call, add it to the stand-in too, with the refusals the real API makes, and a test for each refusal.
- Never commit `.env` or tokens.
