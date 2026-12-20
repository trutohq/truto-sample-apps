# Truto sample apps

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/trutohq/truto-sample-apps)
[![GitMCP](https://img.shields.io/endpoint?url=https://gitmcp.io/badge/trutohq/truto-sample-apps)](https://gitmcp.io/trutohq/truto-sample-apps)

Sample projects that run on [Truto](https://truto.one). Start from one when you build a product or an AI agent that reads and writes your customers' apps (CRM, help desk, HR, accounting) through Truto. Each sample runs with sample data in one command, with no Truto account. Coding agents: read [AGENTS.md](./AGENTS.md) first.

| Sample | What it shows |
| --- | --- |
| [crm-contacts-sync](crm-contacts-sync) | Sync a customer's CRM contacts (HubSpot, Salesforce, Pipedrive and more) into your app with the unified CRM API, and create contacts back. Node.js, no dependencies. Needs the unified APIs (Pro add-on, or its 30-day trial). |
| [ticket-auto-reply](ticket-auto-reply) | Draft a first reply to each open ticket in a customer's help desk (Zendesk, Freshdesk, Intercom and more) with the unified ticketing API, with one place to plug in an LLM. Posts only when asked. Node.js, no dependencies. Needs the unified APIs (Pro add-on, or its 30-day trial). |
| [customer-mcp-server](customer-mcp-server) | Give an AI agent (Claude Code, Cursor, any MCP client) read-only access to one customer's connected app through a short-lived Truto MCP server. Node.js and the MCP SDK. Runs on the Free plan. |
| [partner-demo](partner-demo) | A client app for agencies: users connect HubSpot and QuickBooks, see contacts with unpaid invoices, and give an AI agent read-only access through each account's MCP server. Runs on the Free plan. Its [SETUP.md](partner-demo/SETUP.md) is a prompt that rebuilds it on your own Truto account with your coding agent. |
| [chasewell](chasewell) | Chasewell, an AI collections assistant for a small business: who owes money, how late they are and who to chase first, from HubSpot and QuickBooks. Writes reminder notes to HubSpot and gives an AI agent read-only MCP servers. Try it with sample data in one command. Runs on the Free plan. Its [SETUP.md](chasewell/SETUP.md) is a prompt that rebuilds it on your own Truto account with your coding agent. |
| [ai-native-crm](ai-native-crm) | A CRM for a solo founder that fills itself in from Gmail and Google Calendar and stays in step with HubSpot: who to add, which deals are going cold, each deal's last touch and next meeting. Writes to HubSpot only on a click, never sends email, and gives Claude a read-only MCP server. Hono, React, Vite and Tailwind. Proxy API only, so it runs on the Free plan. |
| [truto-wrapped](truto-wrapped) | Truto Wrapped: a year-in-review story for a person or a team from GitHub or GitLab, Slack, Jira or Linear, their calendar and more, with a pixel character and cards to share. A Claude MCP server builds it from chat. Hono, React, Vite and Tailwind on Cloudflare Workers (Durable Objects, Workflows, KV). Try it with made-up data in one command. Needs the unified APIs (Pro add-on, or its 30-day trial). Its [SETUP.md](truto-wrapped/SETUP.md) is a prompt that runs it on your own Truto account with your coding agent. |

Not a sample to start from, but a fake app to try Truto against:

| Folder | What it is |
| --- | --- |
| [demo-crm-hr](demo-crm-hr) | A fake CRM and HR API with made-up data, read-only, that runs on Cloudflare Workers or Node. Its `truto/` folder connects it to Truto as two integrations with unified CRM and HRIS mappings: a worked example of bringing your own API to Truto. No runtime dependencies. |

Each sample has its own README with the steps to run it.
