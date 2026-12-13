import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startStandIn, sampleData, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { createTrutoClient, nextStep, TrutoApiError } from '../src/truto.mjs'
import { syncContacts, createContact, main } from '../src/sync.mjs'

let standIn
let dir
let truto

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crm-sync-test-'))
})
after(async () => {
  await rm(dir, { recursive: true, force: true })
})
beforeEach(async () => {
  await standIn?.close()
  standIn = await startStandIn({ accounts: [{ id: SAMPLE_ACCOUNT_ID, unified: true, data: sampleData() }], pageSize: 2 })
  truto = createTrutoClient({ token: standIn.token, apiUrl: standIn.url })
})
after(() => standIn?.close())

test('reads every page and writes each contact once', async () => {
  const file = join(dir, 'all.json')
  const result = await syncContacts({ truto, accountId: SAMPLE_ACCOUNT_ID, file, pageSize: 2 })
  assert.deepEqual(result, { total: 3, added: 3, updated: 0 })
  const lists = standIn.state.calls.filter((c) => c.path === '/unified/crm/contacts')
  assert.equal(lists.length, 2, 'two pages of 2 for 3 contacts')
  assert.equal(lists[1].query.next_cursor !== undefined, true, 'the second call sends the cursor')
  const stored = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(stored.contacts['c-101'], {
    id: 'c-101',
    name: 'Ada Park',
    title: 'Head of Operations',
    email: 'ada@example.com',
    company: 'Example Dental',
    updated_at: '2026-11-02T09:15:00.000Z',
  })
})

test('a second sync changes nothing', async () => {
  const file = join(dir, 'twice.json')
  await syncContacts({ truto, accountId: SAMPLE_ACCOUNT_ID, file })
  const again = await syncContacts({ truto, accountId: SAMPLE_ACCOUNT_ID, file })
  assert.deepEqual(again, { total: 3, added: 0, updated: 0 })
})

test('creates a contact with the unified fields', async () => {
  const created = await createContact({ truto, accountId: SAMPLE_ACCOUNT_ID, name: 'Dee Van Example', email: 'dee@example.com' })
  assert.equal(created.name, 'Dee Van Example')
  const call = standIn.state.calls.find((c) => c.method === 'POST')
  assert.equal(call.query.integrated_account_id, SAMPLE_ACCOUNT_ID)
  assert.deepEqual(call.body, { first_name: 'Dee', last_name: 'Van Example', email_addresses: [{ email: 'dee@example.com', type: 'work' }] })
})

test('waits and retries once when Truto answers 429', async () => {
  await standIn.close()
  standIn = await startStandIn({ rateLimitOnce: ['GET /unified/crm/contacts'] })
  truto = createTrutoClient({ token: standIn.token, apiUrl: standIn.url })
  const result = await syncContacts({ truto, accountId: SAMPLE_ACCOUNT_ID, file: join(dir, 'retry.json') })
  assert.equal(result.total, 3)
})

test('a plan without the unified APIs gets a plain next step', async () => {
  standIn.state.accounts[0].unified = false
  const error = await syncContacts({ truto, accountId: SAMPLE_ACCOUNT_ID, file: join(dir, 'no-pro.json') }).catch((e) => e)
  assert.ok(error instanceof TrutoApiError)
  assert.equal(error.status, 402)
  assert.equal(error.code, 'unified_add_on_required')
  assert.match(nextStep(error), /Pro add-on/)
  assert.match(nextStep(error), /Proxy API/)
})

test('main says what is missing before calling Truto', async () => {
  await assert.rejects(main([], { TRUTO_API_TOKEN: 'x' }, () => {}), /TRUTO_INTEGRATED_ACCOUNT_ID is missing/)
  await assert.rejects(main([], { TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID }, () => {}), /TRUTO_API_TOKEN is missing/)
  assert.equal(standIn.state.calls.length, 0)
})

// The stand-in must refuse what the real API refuses, or the tests above
// would pass against calls the real API rejects.
test('stand-in: refuses a wrong token with 401', async () => {
  const wrong = createTrutoClient({ token: 'not-a-token', apiUrl: standIn.url })
  const error = await wrong.get('/unified/crm/contacts', { integrated_account_id: SAMPLE_ACCOUNT_ID }).catch((e) => e)
  assert.equal(error.status, 401)
})

test('stand-in: refuses a unified call without integrated_account_id with 400', async () => {
  const error = await truto.get('/unified/crm/contacts').catch((e) => e)
  assert.equal(error.status, 400)
  assert.deepEqual(error.body, { statusCode: 400, error: 'Bad Request', message: 'integrated_account_id is required' })
})

test('stand-in: refuses an unknown account with 404', async () => {
  const error = await truto.get('/unified/crm/contacts', { integrated_account_id: 'nope' }).catch((e) => e)
  assert.equal(error.status, 404)
})

test('stand-in: refuses a contact with no name, email or phone', async () => {
  const error = await truto.post('/unified/crm/contacts', {}, { integrated_account_id: SAMPLE_ACCOUNT_ID }).catch((e) => e)
  assert.equal(error.status, 400)
  const noEmail = await truto.post('/unified/crm/contacts', { first_name: 'A', email_addresses: [{ type: 'work' }] }, { integrated_account_id: SAMPLE_ACCOUNT_ID }).catch((e) => e)
  assert.equal(noEmail.status, 400)
})
