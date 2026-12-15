import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RESOURCES, SCHEMAS, buildOpenApi } from '../src/openapi.mjs'

const doc = buildOpenApi('https://demo.example')

test('has a list and a get path for every resource, and nothing else', () => {
  const expected = RESOURCES.flatMap((r) => [`/${r.api}/v1/${r.path}`, `/${r.api}/v1/${r.path}/{id}`]).sort()
  assert.deepEqual(Object.keys(doc.paths).sort(), expected)
  for (const item of Object.values(doc.paths)) assert.deepEqual(Object.keys(item), ['get'])
})

test('every $ref points at a schema in the document', () => {
  const refs = JSON.stringify(doc).match(/#\/components\/schemas\/\w+/g)
  for (const ref of new Set(refs)) {
    assert.ok(doc.components.schemas[ref.split('/').pop()], ref)
  }
})

test('operation ids are unique', () => {
  const ids = Object.values(doc.paths).map((p) => p.get.operationId)
  assert.equal(new Set(ids).size, ids.length)
})

test('every filter names a field of its schema', () => {
  for (const resource of RESOURCES) {
    for (const [name, filter] of Object.entries(resource.filters)) {
      for (const field of filter.search ?? [filter.field]) {
        assert.ok(field in SCHEMAS[resource.schema], `${resource.path} filter ${name} reads ${field}`)
      }
    }
  }
})
