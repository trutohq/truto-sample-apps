import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COUNTS, buildDataset, datasetFor, utcDay } from '../src/data.mjs'
import { RESOURCES, SCHEMAS } from '../src/openapi.mjs'
import { schemaErrors } from './schema-check.mjs'

const today = utcDay(new Date('2026-12-15T13:45:00Z'))
const data = buildDataset(today)

test('every record of every resource matches its schema', () => {
  for (const resource of RESOURCES) {
    const records = data[resource.api][resource.path]
    assert.ok(records.length > 0, `${resource.path} has records`)
    for (const record of records) {
      assert.deepEqual(schemaErrors(record, SCHEMAS[resource.schema]), [], `${resource.path} ${record.id}`)
    }
  }
})

test('the counts are the ones the README gives', () => {
  assert.equal(data.crm.users.length, COUNTS.users)
  assert.equal(data.crm.companies.length, COUNTS.companies)
  assert.equal(data.crm.contacts.length, COUNTS.contacts)
  assert.equal(data.crm.deals.length, COUNTS.deals)
  assert.equal(data.crm.notes.length, COUNTS.notes)
  assert.equal(data.hr.departments.length, COUNTS.departments)
  assert.equal(data.hr.employees.length, COUNTS.employees)
  assert.equal(data.hr['time-off'].length, COUNTS.time_off)
})

test('ids are unique and every reference points at a record that exists', () => {
  const ids = (list) => new Set(list.map((r) => r.id))
  for (const resource of RESOURCES) {
    const list = data[resource.api][resource.path]
    assert.equal(ids(list).size, list.length, `${resource.path} ids are unique`)
  }
  const users = ids(data.crm.users)
  const companies = ids(data.crm.companies)
  const contacts = ids(data.crm.contacts)
  const deals = ids(data.crm.deals)
  const departments = ids(data.hr.departments)
  const employees = ids(data.hr.employees)
  for (const c of data.crm.companies) assert.ok(users.has(c.owner_id))
  for (const c of data.crm.contacts) assert.ok(companies.has(c.company_id) && users.has(c.owner_id))
  for (const d of data.crm.deals) {
    assert.ok(companies.has(d.company_id))
    if (d.contact_id) assert.equal(data.crm.contacts.find((c) => c.id === d.contact_id).company_id, d.company_id)
  }
  for (const n of data.crm.notes) {
    assert.ok(companies.has(n.company_id))
    if (n.contact_id) assert.ok(contacts.has(n.contact_id))
    if (n.deal_id) assert.ok(deals.has(n.deal_id))
  }
  for (const d of data.hr.departments) if (d.parent_id) assert.ok(departments.has(d.parent_id))
  for (const e of data.hr.employees) {
    assert.ok(departments.has(e.department_id))
    if (e.manager_id) assert.ok(employees.has(e.manager_id))
  }
  for (const t of data.hr['time-off']) {
    assert.ok(employees.has(t.employee_id))
    if (t.approver_id) assert.ok(employees.has(t.approver_id))
  }
})

test('the same day gives the same records', () => {
  assert.deepEqual(buildDataset(today), data)
})

test('a later day keeps the ids and moves the dates with it', () => {
  const nextDay = buildDataset(today + 24 * 60 * 60 * 1000)
  const a = data.crm.contacts[0]
  const b = nextDay.crm.contacts[0]
  assert.equal(b.id, a.id)
  assert.equal(b.email, a.email)
  assert.equal(Date.parse(b.updated_at) - Date.parse(a.updated_at), 24 * 60 * 60 * 1000)
})

test('no record is dated after the day it is built for, except future plans', () => {
  const end = today + 24 * 60 * 60 * 1000
  for (const resource of RESOURCES) {
    for (const record of data[resource.api][resource.path]) {
      assert.ok(Date.parse(record.created_at) < end, `${record.id} created_at`)
      assert.ok(Date.parse(record.updated_at) < end, `${record.id} updated_at`)
      assert.ok(record.created_at <= record.updated_at, `${record.id} is updated after it was made`)
    }
  }
})

test('datasetFor builds the current UTC day', () => {
  assert.deepEqual(datasetFor(new Date('2026-12-15T23:59:59Z')), data)
})

test('a won or lost deal closed between the day it was made and today', () => {
  const todayDate = new Date(today).toISOString().slice(0, 10)
  for (const deal of data.crm.deals.filter((d) => d.status !== 'open')) {
    assert.ok(deal.close_date >= deal.created_at.slice(0, 10), `${deal.id} closed before it was made`)
    assert.ok(deal.close_date <= todayDate, `${deal.id} closes after today`)
  }
})

test('a time off request that is no longer pending has an approver', () => {
  for (const request of data.hr['time-off'].filter((r) => r.status !== 'pending')) {
    assert.ok(request.approver_id, `${request.id} is ${request.status} with no approver`)
  }
})
