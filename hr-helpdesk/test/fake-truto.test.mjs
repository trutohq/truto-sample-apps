// The stand-in for Truto refuses what Truto and the apps behind it refuse:
// one check for each rule listed at the top of fake-truto.mjs.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'

let fake
before(async () => {
  fake = await startFakeTruto()
})
after(() => fake.close())

async function call(method, path, { body, token = VALID_TOKEN } = {}) {
  const res = await fetch(`${fake.url}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, json, text }
}
const HR = 'integrated_account_id=ia_bamboohr_1'
const DRIVE = 'integrated_account_id=ia_googledrive_1'

describe('Truto', () => {
  test('a wrong API token: 401', async () => {
    assert.equal((await call('GET', '/integrated-account', { token: 'wrong' })).status, 401)
  })

  test('link token: tenant_id for new, integrated_account_id alone for reconnect, scopes as strings', async () => {
    assert.equal((await call('POST', '/link-token', { body: {} })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { tenant_id: 'hr-team', integrated_account_id: 'ia_bamboohr_1' } })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'ia_nope' } })).status, 404)
    assert.equal((await call('POST', '/link-token', { body: { tenant_id: 'hr-team', scopes: 'drive' } })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { tenant_id: 'hr-team', scopes: [''] } })).status, 400)
    const ok = await call('POST', '/link-token', { body: { tenant_id: 'hr-team', scopes: ['https://www.googleapis.com/auth/drive.readonly'] } })
    assert.equal(ok.status, 201)
    assert.match(ok.json.link_token, /^trtlnk_/)
  })

  test('deleting an unknown account: 404', async () => {
    assert.equal((await call('DELETE', '/integrated-account/ia_nope')).status, 404)
  })

  test('proxy: needs integrated_account_id and a known account', async () => {
    assert.equal((await call('GET', '/proxy/employees')).status, 400)
    assert.equal((await call('GET', '/proxy/employees?integrated_account_id=ia_nope')).status, 404)
  })

  test('proxy: a method the resource does not define: 400, and the write is kept for the read-only check', async () => {
    const before = fake.state.writes.length
    const r = await call('POST', `/proxy/employees?${HR}`, { body: { firstName: 'X' } })
    assert.equal(r.status, 400)
    assert.match(r.json.message, /not defined/)
    assert.equal(fake.state.writes.length, before + 1)
    assert.equal((await call('GET', `/proxy/payroll?${HR}`)).status, 400)
  })

  test('a paused account: 401 integrated_account_needs_reauth', async () => {
    const paused = await startFakeTruto()
    try {
      paused.state.accounts.find((a) => a.id === 'ia_bamboohr_1').status = 'needs_reauth'
      const res = await fetch(`${paused.url}/proxy/employees?${HR}`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
      assert.equal(res.status, 401)
      assert.equal((await res.json()).truto_error_code, 'integrated_account_needs_reauth')
    } finally {
      await paused.close()
    }
  })
})

describe('BambooHR', () => {
  test('an unknown employee: the app\'s 404', async () => {
    const r = await call('GET', `/proxy/employees/999?${HR}`)
    assert.equal(r.status, 404)
    assert.equal(r.json.truto_is_remote_error, true)
  })

  test('time off: needs employee_id, and end as YYYY-MM-DD', async () => {
    assert.equal((await call('GET', `/proxy/time_off_balances?${HR}`)).status, 400)
    const bad = await call('GET', `/proxy/time_off_balances?${HR}&employee_id=101&end=16/12/2026`)
    assert.equal(bad.status, 400)
    assert.equal(bad.json.truto_is_remote_error, true)
    assert.equal((await call('GET', `/proxy/time_off_balances?${HR}&employee_id=999`)).status, 404)
    assert.equal((await call('GET', `/proxy/time_off_balances?${HR}&employee_id=101&end=2026-12-16`)).status, 200)
  })
})

describe('Google Drive', () => {
  test('an unknown file: Drive\'s 404 notFound', async () => {
    const r = await call('GET', `/proxy/files/nope?${DRIVE}`)
    assert.equal(r.status, 404)
    assert.equal(r.json.error.errors[0].reason, 'notFound')
  })

  test('export: needs mimeType, and only Docs export as text/plain', async () => {
    assert.equal((await call('GET', `/proxy/file_exports/doc_1?${DRIVE}`)).status, 400)
    const folder = await call('GET', `/proxy/file_exports/fld_handbook_1?${DRIVE}&mimeType=text/plain`)
    assert.equal(folder.status, 403)
    assert.equal(folder.json.error.errors[0].reason, 'fileNotExportable')
    assert.equal((await call('GET', `/proxy/file_exports/doc_1?${DRIVE}&mimeType=application/pdf`)).status, 403)
    const ok = await call('GET', `/proxy/file_exports/doc_1?${DRIVE}&mimeType=text/plain`)
    assert.equal(ok.status, 200)
    assert.ok(ok.text.length > 0)
  })

  test('no read access: 403 scopes_missing', async () => {
    const limited = await startFakeTruto()
    try {
      limited.state.accounts.find((a) => a.id === 'ia_googledrive_1').missingScopes = ['https://www.googleapis.com/auth/drive.readonly']
      const res = await fetch(`${limited.url}/proxy/files?${DRIVE}`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
      assert.equal(res.status, 403)
      assert.equal((await res.json()).truto_error_insight.forbidden_error.value.refusal_basis, 'scopes_missing')
    } finally {
      await limited.close()
    }
  })

  test('the free plan\'s Google calls: 429 truto_app_call_limit, with an export weighing 2', async () => {
    const small = await startFakeTruto({ googleCallLimit: 2 })
    try {
      const get = (path) => fetch(`${small.url}${path}`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
      assert.equal((await get(`/proxy/files?${DRIVE}`)).status, 200)
      const res = await get(`/proxy/file_exports/doc_1?${DRIVE}&mimeType=text/plain`)
      assert.equal(res.status, 429)
      assert.equal((await res.json()).truto_error_code, 'truto_app_call_limit')
      assert.equal((await get(`/proxy/files?${DRIVE}`)).status, 200)
    } finally {
      await small.close()
    }
  })
})
