import { test, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startStandIn, sampleData, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { createTrutoClient, nextStep, TrutoApiError } from '../src/truto.mjs'
import { listOpenTickets, postReply, draftReply, main } from '../src/reply.mjs'

let standIn
let truto
let dir
let env

beforeEach(async () => {
  await standIn?.close()
  standIn = await startStandIn({ accounts: [{ id: SAMPLE_ACCOUNT_ID, unified: true, data: sampleData() }], pageSize: 1 })
  truto = createTrutoClient({ token: standIn.token, apiUrl: standIn.url })
  dir = await mkdtemp(join(tmpdir(), 'ticket-reply-test-'))
  env = { TRUTO_API_URL: standIn.url, TRUTO_API_TOKEN: standIn.token, TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID, REPLIED_FILE: join(dir, 'replied.json') }
})
after(async () => {
  await standIn?.close()
  await rm(dir, { recursive: true, force: true })
})

const comments = () => standIn.state.accounts[0].data.comments

test('lists only open tickets, across pages', async () => {
  const tickets = await listOpenTickets({ truto, accountId: SAMPLE_ACCOUNT_ID })
  assert.deepEqual(tickets.map((t) => t.id), ['t-501', 't-502'])
  const calls = standIn.state.calls.filter((c) => c.path === '/unified/ticketing/tickets')
  assert.equal(calls.length, 2, 'page size 1, so two calls')
  assert.ok(calls.every((c) => c.query.status === 'open' && c.query.integrated_account_id === SAMPLE_ACCOUNT_ID))
})

test('a help desk that ignores the status filter: --send posts nothing on a closed ticket', async () => {
  await standIn.close()
  standIn = await startStandIn({ accounts: [{ id: SAMPLE_ACCOUNT_ID, unified: true, data: sampleData() }], ignoredQuery: ['status'] })
  env = { ...env, TRUTO_API_URL: standIn.url }
  const result = await main(['--send'], env, () => {})
  assert.deepEqual(result, { tickets: 2, posted: 2 })
  assert.deepEqual(comments().map((c) => c.ticket.id).sort(), ['t-501', 't-502'], 'no reply on the closed t-503')
})

test('Help Scout style: an "active" ticket gets a reply, a closed one is skipped and named', async () => {
  await standIn.close()
  const data = sampleData()
  data.tickets = [
    { id: 't-601', name: 'Where is my order?', status: { id: 'active', name: 'active' }, created_by: { id: 'u-1', name: 'Kim Example' } },
    { id: 't-602', name: 'Card declined', status: { id: 'Open', name: 'Open' }, created_by: { id: 'u-2', name: 'Lee Example' } },
    { id: 't-603', name: 'All sorted', status: { id: 'closed', name: 'closed' }, created_by: { id: 'u-1', name: 'Kim Example' } },
  ]
  standIn = await startStandIn({ accounts: [{ id: SAMPLE_ACCOUNT_ID, unified: true, data }], ignoredQuery: ['status'] })
  env = { ...env, TRUTO_API_URL: standIn.url }
  const lines = []
  const result = await main(['--send'], env, (line) => lines.push(line))
  assert.deepEqual(result, { tickets: 2, posted: 2 })
  assert.deepEqual(comments().map((c) => c.ticket.id).sort(), ['t-601', 't-602'])
  assert.ok(lines.includes('Skipped 1 ticket whose status is not open or active: closed.'), lines.join('\n'))
})

test('the draft greets the person and names the ticket', async () => {
  const text = await draftReply({ name: 'Printer on fire', created_by: { name: 'Sam Example' } })
  assert.match(text, /^Hi Sam,/)
  assert.match(text, /"Printer on fire"/)
})

test('without --send, nothing is posted', async () => {
  const result = await main([], env, () => {})
  assert.deepEqual(result, { tickets: 2, posted: 0 })
  assert.equal(comments().length, 0)
  assert.ok(!standIn.state.calls.some((c) => c.method === 'POST'))
})

test('--send posts one comment per open ticket, and never twice', async () => {
  assert.deepEqual(await main(['--send'], env, () => {}), { tickets: 2, posted: 2 })
  assert.deepEqual(comments().map((c) => c.ticket.id), ['t-501', 't-502'])
  assert.equal(comments()[0].is_private, undefined, 'a public reply by default')
  assert.deepEqual(await main(['--send'], env, () => {}), { tickets: 2, posted: 0 })
  assert.equal(comments().length, 2)
})

test('--internal posts an internal note', async () => {
  await postReply({ truto, accountId: SAMPLE_ACCOUNT_ID, ticketId: 't-501', body: 'note', internal: true })
  assert.equal(comments()[0].is_private, true)
  assert.equal(comments()[0].is_internal, true)
})

test('a plan without the unified APIs gets a plain next step', async () => {
  standIn.state.accounts[0].unified = false
  const error = await main([], env, () => {}).catch((e) => e)
  assert.ok(error instanceof TrutoApiError)
  assert.equal(error.code, 'unified_add_on_required')
  assert.match(nextStep(error), /Pro add-on/)
})

// The stand-in must refuse what the real API refuses.
test('stand-in: refuses a comment without a ticket id, or on an unknown ticket', async () => {
  const noTicket = await truto.post('/unified/ticketing/comments', { body: 'x' }, { integrated_account_id: SAMPLE_ACCOUNT_ID }).catch((e) => e)
  assert.equal(noTicket.status, 400)
  const unknown = await postReply({ truto, accountId: SAMPLE_ACCOUNT_ID, ticketId: 't-999', body: 'x' }).catch((e) => e)
  assert.equal(unknown.status, 404)
})

test('stand-in: refuses calls without integrated_account_id or with a wrong token', async () => {
  const noAccount = await truto.get('/unified/ticketing/tickets').catch((e) => e)
  assert.equal(noAccount.body.message, 'integrated_account_id is required')
  const wrong = createTrutoClient({ token: 'wrong', apiUrl: standIn.url })
  assert.equal((await wrong.get('/unified/ticketing/tickets', { integrated_account_id: SAMPLE_ACCOUNT_ID }).catch((e) => e)).status, 401)
})
