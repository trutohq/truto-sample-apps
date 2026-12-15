// Runs every unified mapping in truto/ over the API's own records and checks
// the output against Truto's unified crm and hris models (field names, types
// and enums, saved in fixtures/unified-models.json). Sends every mapped query
// to the API and expects it to be accepted.
//
// The mappings use only standard JSONata, so they run the same here (jsonata
// 2.2.1) as in Truto, whose engine adds functions on top of it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import jsonata from 'jsonata'
import { handle } from '../src/worker.mjs'
import { trutoFiles } from '../scripts/write-truto-files.mjs'

const MODELS = JSON.parse(readFileSync(new URL('./fixtures/unified-models.json', import.meta.url), 'utf8'))
const KEY = 'test-key'
const env = { DEMO_API_KEY: KEY }
const files = trutoFiles()

const PAIRS = [
  ['demo-crm.json', 'demo-crm.crm.mappings.json'],
  ['demo-hr.json', 'demo-hr.hris.mappings.json'],
]

// Unified list queries a caller can send. status differs per resource.
const SAMPLE_QUERY = {
  search_term: 'a',
  owner_id: 'usr_001',
  account_id: 'com_001',
  email: 'nobody@example.com',
  contact_id: 'con_001',
  opportunity_id: 'deal_001',
  group_id: 'dep_01',
  employee_id: 'emp_001',
  employment_status: 'inactive',
  is_active: true,
}
const SAMPLE_STATUS = { deals: 'won', time_off_requests: 'approved' }

async function get(path, query = {}) {
  const url = new URL(`https://demo.test${path}`)
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)
  const response = await handle(new Request(url, { headers: { authorization: `Bearer ${KEY}` } }), env)
  return { status: response.status, body: await response.json() }
}

async function allRecords(path) {
  const records = []
  let cursor
  do {
    const { status, body } = await get(path, cursor ? { limit: 100, cursor } : { limit: 100 })
    assert.equal(status, 200, path)
    records.push(...body.data)
    cursor = body.next_cursor
  } while (cursor)
  return records
}

function typeOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

// Returns a list of problems: unknown fields, wrong types, values outside an enum.
export function modelErrors(value, schema, where) {
  if (value === null || value === undefined) return []
  const errors = []
  const actual = typeOf(value)
  const expected = schema.type
  const ok =
    !expected ||
    actual === expected ||
    (expected === 'integer' && actual === 'number' && Number.isInteger(value))
  if (!ok) return [`${where}: ${actual}, the model has ${expected}`]
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${where}: "${value}" is not one of ${schema.enum.join(', ')}`)
  if (actual === 'object' && schema.properties) {
    for (const [key, child] of Object.entries(value)) {
      if (!schema.properties[key]) errors.push(`${where}.${key}: not a field of the model`)
      else errors.push(...modelErrors(child, schema.properties[key], `${where}.${key}`))
    }
  }
  if (actual === 'array' && schema.items) {
    value.forEach((item, i) => errors.push(...modelErrors(item, schema.items, `${where}[${i}]`)))
  }
  return errors
}

for (const [integrationName, mappingName] of PAIRS) {
  const integration = files[integrationName]
  const mapping = files[mappingName]
  const model = MODELS[mapping.unified_model_name]

  for (const cell of mapping.cells) {
    const label = `${mapping.unified_model_name} ${cell.unified_resource_name}.${cell.unified_method_name}`
    const resourceSchema = model.resources[cell.unified_resource_name]
    const listPath = integration.config.resources[cell.config.resource].list.path

    test(`${label}: every record maps to fields, types and enums of the unified model`, async () => {
      assert.ok(resourceSchema, `the ${mapping.unified_model_name} model has no ${cell.unified_resource_name}`)
      const expression = jsonata(cell.config.response_mapping)
      const records = await allRecords(listPath)
      assert.ok(records.length > 0)
      const errors = new Set()
      for (const record of records) {
        const mapped = await expression.evaluate({ response: record })
        assert.equal(typeOf(mapped), 'object', `${record.id} did not map to an object`)
        assert.equal(typeof mapped.id, 'string')
        for (const error of modelErrors(mapped, resourceSchema, cell.unified_resource_name)) errors.add(error)
      }
      assert.deepEqual([...errors].slice(0, 10), [])
    })

    if (cell.config.query_mapping) {
      test(`${label}: the mapped query is accepted by the API`, async () => {
        const query = { ...SAMPLE_QUERY, status: SAMPLE_STATUS[cell.config.resource] ?? 'open' }
        const mapped = (await jsonata(cell.config.query_mapping).evaluate({ query })) ?? {}
        const params = Object.fromEntries(Object.entries(mapped).filter(([, v]) => v !== undefined && v !== null))
        assert.ok(Object.keys(params).length > 0, 'the sample query maps to no filter')
        const { status, body } = await get(listPath, params)
        assert.equal(status, 200, JSON.stringify({ params, body }))
      })
    }
  }
}

test('the model check catches a value outside an enum and an unknown field', () => {
  const schema = MODELS.hris.resources.employees
  const errors = modelErrors({ id: 'x', employments: [{ employment_type: 'contractor' }], made_up: 1 }, schema, 'employees')
  assert.equal(errors.length, 2, errors.join('\n'))
})
