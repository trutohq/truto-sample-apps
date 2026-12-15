import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { trutoFiles } from '../scripts/write-truto-files.mjs'
import { RESOURCES } from '../src/openapi.mjs'

const dir = new URL('../truto/', import.meta.url)

test('the files in truto/ are what `npm run truto-files` writes', () => {
  const expected = trutoFiles()
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(expected).sort())
  for (const [name, content] of Object.entries(expected)) {
    assert.deepEqual(JSON.parse(readFileSync(new URL(name, dir), 'utf8')), content, `truto/${name} is out of date: run npm run truto-files`)
  }
})

test('every API resource is in an integration, and only list and get, marked read-only', () => {
  const files = trutoFiles()
  const crm = files['demo-crm.json'].config.resources
  const hr = files['demo-hr.json'].config.resources
  const all = { ...crm, ...hr }
  assert.equal(Object.keys(all).length, Object.keys(RESOURCES).length)
  for (const [name, methods] of Object.entries(all)) {
    assert.deepEqual(Object.keys(methods).sort(), ['get', 'list'], name)
    for (const m of Object.values(methods)) assert.equal(m.mcp_annotations?.readOnlyHint, true, name)
  }
})

test('every mapping names a resource and method of its integration', () => {
  const files = trutoFiles()
  for (const [integration, mappings] of [['demo-crm.json', 'demo-crm.crm.mappings.json'], ['demo-hr.json', 'demo-hr.hris.mappings.json']]) {
    const resources = files[integration].config.resources
    for (const cell of files[mappings].cells) {
      assert.ok(resources[cell.config.resource]?.[cell.config.method], `${cell.unified_resource_name} → ${cell.config.resource}.${cell.config.method}`)
      assert.ok(['list', 'get'].includes(cell.unified_method_name))
    }
  }
})
