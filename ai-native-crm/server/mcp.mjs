// The app's read-only MCP server, so Claude can answer "who should I follow
// up with today?". It answers from what the app read last (the pages' Refresh)
// and never calls Truto: no tool reads or writes HubSpot, Gmail or Calendar.
//
// Stateless: each POST gets a new server and transport, so two clients never
// share a session. It answers on this computer only (server/app.mjs).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { followUpsToday, formatDay } from './crm.mjs'

export const NOT_LOADED = 'Open the app and press Refresh first.'
const MAX_RESULTS = 20

const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })
const day = (iso) => (iso ? formatDay(iso) : null)

// A person as a tool answers: no ids, the last few emails by subject only.
function personView(p) {
  return {
    name: p.name,
    email: p.email,
    company: p.company,
    in_hubspot: p.inHubSpot,
    last_email: day(p.lastEmail),
    next_meeting: p.nextMeeting ? { title: p.nextMeeting.title, on: day(p.nextMeeting.start) } : null,
    recent_emails: p.emails.slice(0, 5).map((m) => ({ subject: m.subject, on: day(m.at), direction: m.direction })),
  }
}

function dealView(d) {
  return {
    name: d.name,
    company: d.company,
    contacts: d.contacts,
    stage: d.stageLabel,
    amount: d.amount,
    last_touch: day(d.lastTouch),
    days_quiet: d.daysQuiet,
    next_meeting: d.nextMeeting ? { title: d.nextMeeting.title, on: day(d.nextMeeting.start) } : null,
    going_cold: d.goingCold,
  }
}

export function createMcpServer({ crm, now = () => Date.now() }) {
  const server = new McpServer({ name: 'ai-native-crm', version: '1.0.0' })
  const read = { readOnlyHint: true, openWorldHint: false }

  server.registerTool(
    'follow_ups_today',
    {
      title: 'Follow-ups for today',
      description: 'Who the founder should follow up with today, and why: meetings today, people waiting for a reply, and people on deals going cold.',
      annotations: read,
    },
    async () => {
      const view = crm()
      if (!view) return text(NOT_LOADED)
      const items = followUpsToday(view, now())
      return text({ follow_ups: items.map(({ name, email, why }) => ({ name, email, why })), note: view.coldCheck.reason || undefined })
    }
  )

  server.registerTool(
    'find_person',
    {
      title: 'Find a person',
      description: 'Finds people by name, email or company, with their last email and next meeting.',
      inputSchema: { query: z.string().min(1).max(200).describe('A name, email address or company') },
      annotations: read,
    },
    async ({ query }) => {
      const view = crm()
      if (!view) return text(NOT_LOADED)
      const q = query.trim().toLowerCase()
      const found = view.people.filter((p) => [p.name, p.email, p.company].some((v) => v && v.toLowerCase().includes(q)))
      return text({ people: found.slice(0, MAX_RESULTS).map(personView), more: Math.max(found.length - MAX_RESULTS, 0) })
    }
  )

  server.registerTool(
    'deal_status',
    {
      title: 'Deal status',
      description: 'A deal\'s stage, last touch, next meeting and whether it is going cold. Without a name, lists every open deal.',
      inputSchema: { name: z.string().max(200).optional().describe('Part of the deal\'s name or company') },
      annotations: read,
    },
    async ({ name }) => {
      const view = crm()
      if (!view) return text(NOT_LOADED)
      const q = (name || '').trim().toLowerCase()
      const found = view.deals.filter((d) => (q ? [d.name, d.company].some((v) => v && v.toLowerCase().includes(q)) : d.open !== false))
      return text({ deals: found.slice(0, MAX_RESULTS).map(dealView), more: Math.max(found.length - MAX_RESULTS, 0), note: view.coldCheck.reason || undefined })
    }
  )
  return server
}

export async function handleMcp(request, options) {
  const server = createMcpServer(options)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await transport.close().catch(() => {})
    await server.close().catch(() => {})
  }
}
