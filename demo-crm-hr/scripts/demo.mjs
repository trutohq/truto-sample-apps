// Starts the API on 127.0.0.1 with a local key and makes a few calls.

import { startServer } from '../src/node-server.mjs'

const key = 'local-demo-key'
const server = await startServer({ port: 0, env: { DEMO_API_KEY: key } })
const base = `http://127.0.0.1:${server.address().port}`

async function call(method, path, withKey = true) {
  const response = await fetch(base + path, {
    method,
    headers: withKey ? { authorization: `Bearer ${key}` } : {},
  })
  return { status: response.status, body: await response.json() }
}

const contacts = await call('GET', '/crm/v1/contacts?limit=3')
console.log('GET /crm/v1/contacts?limit=3 ->', contacts.status)
for (const c of contacts.body.data) console.log(`  ${c.id}  ${c.first_name} ${c.last_name}  ${c.email}`)

const employees = await call('GET', '/hr/v1/employees?limit=3&employment_status=active')
console.log('GET /hr/v1/employees?limit=3&employment_status=active ->', employees.status)
for (const e of employees.body.data) console.log(`  ${e.id}  ${e.first_name} ${e.last_name}  ${e.job_title}`)

const write = await call('POST', '/crm/v1/contacts')
console.log('POST /crm/v1/contacts ->', write.status, write.body.error.message)

const noKey = await call('GET', '/crm/v1/contacts', false)
console.log('GET /crm/v1/contacts without a key ->', noKey.status, noKey.body.error.message)

server.close()
