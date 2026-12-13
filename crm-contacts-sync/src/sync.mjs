// Syncs one customer's CRM contacts into a local JSON file, through Truto's
// unified CRM API, and can create a contact in their CRM.
//
//   npm start                          sync every contact into .data/contacts.json
//   npm start -- --create "Ada Park" ada@example.com
//
// The same code works for HubSpot, Salesforce, Pipedrive, Zoho CRM and every
// other CRM Truto's unified CRM API supports: only the connected account
// changes.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createTrutoClient, nextStep } from './truto.mjs'

const CONTACTS = '/unified/crm/contacts'

// The fields this app keeps. Truto also returns `remote_data` (the app's own
// record) unless asked not to; the store leaves it out.
function toRow(contact) {
  return {
    id: contact.id,
    name: contact.name || [contact.first_name, contact.last_name].filter(Boolean).join(' ') || null,
    title: contact.title || null,
    email: contact.email_addresses?.[0]?.email || null,
    company: contact.account?.name || null,
    updated_at: contact.updated_at || null,
  }
}

export async function readStore(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return { contacts: {} }
    throw error
  }
}

// Reads every page (following next_cursor) and upserts each contact by id.
// Running it twice changes nothing the second time.
export async function syncContacts({ truto, accountId, file, pageSize = 100 }) {
  const store = await readStore(file)
  let added = 0
  let updated = 0
  for await (const page of truto.pages(CONTACTS, {
    integrated_account_id: accountId,
    limit: pageSize,
    truto_ignore_remote_data: true,
  })) {
    for (const contact of page) {
      const row = toRow(contact)
      const before = store.contacts[row.id]
      if (!before) added++
      else if (JSON.stringify(before) !== JSON.stringify(row)) updated++
      store.contacts[row.id] = row
    }
  }
  store.synced_at = new Date().toISOString()
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(store, null, 2) + '\n')
  return { total: Object.keys(store.contacts).length, added, updated }
}

export async function createContact({ truto, accountId, name, email }) {
  const [first_name, ...rest] = String(name || '').trim().split(/\s+/)
  const body = {
    first_name: first_name || undefined,
    last_name: rest.join(' ') || undefined,
    email_addresses: email ? [{ email, type: 'work' }] : undefined,
  }
  return truto.post(CONTACTS, body, { integrated_account_id: accountId })
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const accountId = env.TRUTO_INTEGRATED_ACCOUNT_ID
  if (!accountId) throw new Error('TRUTO_INTEGRATED_ACCOUNT_ID is missing: the id of the connected CRM account, from the Truto dashboard.')
  const truto = createTrutoClient({ token: env.TRUTO_API_TOKEN, apiUrl: env.TRUTO_API_URL || undefined })
  const file = env.CONTACTS_FILE || '.data/contacts.json'

  if (argv[0] === '--create') {
    const created = await createContact({ truto, accountId, name: argv[1], email: argv[2] })
    log(`Created contact ${created.id} (${created.name || argv[1]}) in the CRM.`)
  }
  const result = await syncContacts({ truto, accountId, file })
  log(`Synced ${result.total} contacts into ${file}: ${result.added} new, ${result.updated} changed.`)
  return result
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(nextStep(error))
    process.exitCode = 1
  })
}
