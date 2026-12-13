// Drafts a first reply to each open ticket in a customer's help desk, through
// Truto's unified ticketing API, and posts it as a comment only when asked.
//
//   npm start                 print a draft for each open ticket (sends nothing)
//   npm start -- --send       post each draft as a comment on its ticket
//   npm start -- --send --internal   post them as internal notes instead
//
// Works the same for Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front
// and every other help desk whose unified ticket mapping gives a status name
// (open or active). A help desk whose mapping gives no unified status name
// (HubSpot, Jira Service Management, Salesforce today) gets no replies until
// its mapping sets one: the script never posts on a ticket it cannot tell is open.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createTrutoClient, nextStep } from './truto.mjs'

// The place to plug in a language model. It gets the ticket and returns the
// reply text. The template below needs no model and no key, so the example
// runs as it is. To use a model, call it here (for example with the Vercel
// AI SDK or Anthropic's SDK) and return its text. Keep a person in the loop:
// the script only posts with --send.
export async function draftReply(ticket) {
  const name = ticket.created_by?.name?.split(' ')[0] || 'there'
  return [
    `Hi ${name},`,
    '',
    `Thanks for writing to us about "${ticket.name}". We have your request and a person from our team will get back to you shortly.`,
    '',
    'Best regards,',
    'Support',
  ].join('\n')
}

// The unified status names that mean a ticket still waits for an answer:
// 'open' on most help desks, 'active' on Help Scout and others like it.
export const OPEN_STATUS_NAMES = ['open', 'active']

export function isOpenTicket(ticket) {
  const name = ticket.status?.name
  return typeof name === 'string' && OPEN_STATUS_NAMES.includes(name.toLowerCase())
}

// Asks Truto for open tickets, then keeps only the ones whose unified status is
// open or active. The status filter reaches the help desk only where its
// unified mapping maps it; on the others Truto answers every ticket, closed
// ones too. onSkip gets each ticket that was left out.
export async function listOpenTickets({ truto, accountId, max = 20, onSkip = () => {} }) {
  const tickets = await truto.listAll('/unified/ticketing/tickets', { integrated_account_id: accountId, status: 'open', truto_ignore_remote_data: true }, { max })
  return tickets.filter((ticket) => {
    if (isOpenTicket(ticket)) return true
    onSkip(ticket)
    return false
  })
}

export async function postReply({ truto, accountId, ticketId, body, internal = false }) {
  // Help desks name an internal note differently, and Truto maps both
  // fields: is_private on some, is_internal on others. Send both.
  const note = internal ? { is_private: true, is_internal: true } : {}
  return truto.post('/unified/ticketing/comments', { ticket: { id: ticketId }, body, ...note }, { integrated_account_id: accountId })
}

// The tickets already answered, so a second --send does not reply twice.
async function readReplied(file) {
  try {
    return new Set(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return new Set()
    throw error
  }
}

async function saveReplied(file, ids) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify([...ids], null, 2) + '\n')
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const accountId = env.TRUTO_INTEGRATED_ACCOUNT_ID
  if (!accountId) throw new Error('TRUTO_INTEGRATED_ACCOUNT_ID is missing: the id of the connected help desk account, from the Truto dashboard.')
  const truto = createTrutoClient({ token: env.TRUTO_API_TOKEN, apiUrl: env.TRUTO_API_URL || undefined })
  const send = argv.includes('--send')
  const internal = argv.includes('--internal')

  const repliedFile = env.REPLIED_FILE || '.data/replied.json'
  const replied = await readReplied(repliedFile)

  const skipped = []
  const tickets = await listOpenTickets({ truto, accountId, onSkip: (ticket) => skipped.push(ticket) })
  log(`${tickets.length} open ticket${tickets.length === 1 ? '' : 's'}.`)
  if (skipped.length) {
    const names = [...new Set(skipped.map((ticket) => ticket.status?.name ?? '(no status name)'))]
    log(`Skipped ${skipped.length} ticket${skipped.length === 1 ? '' : 's'} whose status is not open or active: ${names.join(', ')}.`)
  }
  let posted = 0
  for (const ticket of tickets) {
    if (replied.has(ticket.id)) {
      log(`\n--- Ticket ${ticket.id}: already answered, skipped.`)
      continue
    }
    const body = await draftReply(ticket)
    log(`\n--- Ticket ${ticket.id}: ${ticket.name}\n${body}`)
    if (send) {
      await postReply({ truto, accountId, ticketId: ticket.id, body, internal })
      posted++
      replied.add(ticket.id)
      await saveReplied(repliedFile, replied)
      log(`(posted as ${internal ? 'an internal note' : 'a reply'})`)
    }
  }
  log(send ? `\nPosted ${posted} repl${posted === 1 ? 'y' : 'ies'}.` : '\nNothing was sent. Run with --send to post these replies.')
  return { tickets: tickets.length, posted }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(nextStep(error))
    process.exitCode = 1
  })
}
