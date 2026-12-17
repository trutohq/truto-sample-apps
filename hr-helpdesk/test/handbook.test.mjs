// The handbook: finding the folder, reading the docs once, searching them,
// and one plain sentence for each way Google Drive can fail.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { AppError, SAY } from '../server/errors.mjs'
import { createHandbook, searchDocs } from '../server/handbook.mjs'
import { createTrutoClient } from '../server/truto.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { seedAccounts, seedDocs, HANDBOOK_FOLDER } from './seed.mjs'
import { ASKER, callsTo, startApp } from './helpers.mjs'

const docs = seedDocs().map((d) => ({ title: d.name, url: d.webViewLink, text: d.text }))

describe('searching the docs', () => {
  test('a question finds its policy, with the passage that answers it', () => {
    const [hit] = searchDocs(docs, 'What is the parental leave policy?')
    assert.equal(hit.title, 'Parental leave')
    assert.match(hit.excerpt, /26 weeks/)
  })
  test('"taxi" finds the expenses doc', () => {
    assert.equal(searchDocs(docs, 'Can I expense a taxi to the airport?')[0].title, 'Expenses')
  })
  test('payday finds the pay dates doc', () => {
    assert.equal(searchDocs(docs, 'When is payday?')[0].title, 'Pay and payroll dates')
  })
  test('"vacation" reads as leave, so carrying it over finds the annual leave doc', () => {
    const [hit] = searchDocs(docs, 'Will my vacation carry over?')
    assert.equal(hit.title, 'Annual leave')
    assert.match(hit.excerpt, /carry up to 5 unused days/)
  })
  test('a topic no doc covers finds nothing', () => {
    assert.deepEqual(searchDocs(docs, 'Can I bring my dog to the office?'), [])
  })
})

describe('reading the handbook from Google Drive', () => {
  let fake
  let truto
  before(async () => {
    fake = await startFakeTruto()
    truto = createTrutoClient({ token: VALID_TOKEN, apiUrl: fake.url, log: () => {}, sleep: async () => {} })
  })
  after(() => fake.close())

  test('finds the folder named Handbook, and exports each doc once', async () => {
    const handbook = createHandbook({ truto, accountId: 'ia_googledrive_1' })
    const [hit] = await handbook.search('sick days')
    assert.equal(hit.title, 'Sick leave')
    assert.equal(hit.url, 'https://docs.google.com/document/d/doc_2/edit')
    await handbook.search('parental leave')
    assert.equal(callsTo(fake, /^\/proxy\/file_exports\//).length, 10)
    // Every call is a read.
    assert.deepEqual(fake.state.writes, [])
    assert.ok(fake.state.calls.every((c) => c.method === 'GET'))
  })

  test('a doc changed in Drive is exported again; the others are not', async () => {
    const accounts = seedAccounts()
    const local = await startFakeTruto({ accounts })
    const t = createTrutoClient({ token: VALID_TOKEN, apiUrl: local.url, log: () => {}, sleep: async () => {} })
    let clock = 0
    const handbook = createHandbook({ truto: t, accountId: 'ia_googledrive_1', now: () => clock })
    await handbook.search('leave')
    const doc = accounts[1].data.files.find((f) => f.id === 'doc_3')
    doc.modifiedTime = '2026-12-01T09:00:00.000Z'
    doc.text = 'Parents get 30 weeks of parental leave.'
    clock += 10 * 60_000
    const [hit] = await handbook.search('parental leave')
    assert.match(hit.excerpt, /30 weeks/)
    assert.equal(callsTo(local, /^\/proxy\/file_exports\//).length, 11)
    await local.close()
  })

  test('HANDBOOK_FOLDER_ID names the folder', async () => {
    const handbook = createHandbook({ truto, accountId: 'ia_googledrive_1', folderId: HANDBOOK_FOLDER })
    assert.equal((await handbook.search('laptop'))[0].title, 'Equipment and IT')
  })

  const refused = async (promise, sentence) => {
    const error = await promise.catch((e) => e)
    assert.ok(error instanceof AppError, String(error))
    assert.equal(error.message, sentence)
  }

  test('no folder called Handbook: one sentence', async () => {
    const accounts = seedAccounts()
    accounts[1].data.files = accounts[1].data.files.filter((f) => f.id !== HANDBOOK_FOLDER)
    const local = await startFakeTruto({ accounts })
    const t = createTrutoClient({ token: VALID_TOKEN, apiUrl: local.url, log: () => {} })
    await refused(createHandbook({ truto: t, accountId: 'ia_googledrive_1' }).search('leave'), SAY.noHandbookFolder)
    await local.close()
  })

  test('a wrong HANDBOOK_FOLDER_ID: one sentence', async () => {
    await refused(createHandbook({ truto, accountId: 'ia_googledrive_1', folderId: 'not-a-folder' }).search('leave'), SAY.wrongHandbookFolder)
  })

  test('HANDBOOK_FOLDER_ID naming a doc, not a folder: the same sentence', async () => {
    await refused(createHandbook({ truto, accountId: 'ia_googledrive_1', folderId: 'doc_1' }).search('leave'), SAY.wrongHandbookFolder)
  })

  test('a folder with no Google Docs: one sentence', async () => {
    const accounts = seedAccounts()
    accounts[1].data.files = accounts[1].data.files.filter((f) => f.id === HANDBOOK_FOLDER)
    const local = await startFakeTruto({ accounts })
    const t = createTrutoClient({ token: VALID_TOKEN, apiUrl: local.url, log: () => {} })
    await refused(createHandbook({ truto: t, accountId: 'ia_googledrive_1' }).search('leave'), SAY.emptyHandbook)
    await local.close()
  })
})

describe('Drive failures, as the Ask page sees them', () => {
  test('Drive without read access (403 scopes_missing): reconnect and allow everything', async () => {
    const accounts = seedAccounts()
    accounts[1].missingScopes = ['https://www.googleapis.com/auth/drive.readonly']
    const h = await startApp({ fake: { accounts } })
    const r = await h.ask('What is the parental leave policy?')
    assert.equal(r.status, 502)
    assert.equal(r.json.code, 'missing_scope')
    assert.equal(r.json.error, 'Google Drive didn\'t give the helpdesk read access. Reconnect it on the Connections page and allow everything it asks for.')
    await h.close()
  })

  test('the Drive account deleted in Truto (404): "Connect Google Drive to ask about policies."', async () => {
    const h = await startApp({ fake: { faults: [{ path: /^\/proxy\/files$/, status: 404, body: { statusCode: 404, error: 'Not Found', message: 'Integrated account not found' } }] } })
    const r = await h.ask('What is the parental leave policy?')
    assert.equal(r.status, 409)
    assert.equal(r.json.code, 'not_connected')
    assert.equal(r.json.error, SAY.handbookNotConnected)
    await h.close()
  })

  test('Drive not connected: "Connect Google Drive to ask about policies."', async () => {
    const h = await startApp()
    await h.call('DELETE', '/api/accounts/ia_googledrive_1')
    const r = await h.ask('What is the parental leave policy?', ASKER)
    assert.equal(r.status, 409)
    assert.equal(r.json.error, SAY.handbookNotConnected)
    await h.close()
  })

  test('the month\'s Google calls used: one sentence', async () => {
    const h = await startApp({ fake: { googleCallLimit: 1 } })
    const r = await h.ask('What is the parental leave policy?')
    assert.equal(r.status, 502)
    assert.equal(r.json.error, 'You\'ve used this month\'s Truto calls for Google Drive.')
    await h.close()
  })
})
