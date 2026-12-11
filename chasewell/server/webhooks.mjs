// Truto webhooks: check X-Truto-Signature, drop repeats, keep the account's status.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { storedAccount } from './store.mjs'

// The header is `format=sha256,v=<URL-safe Base64 HMAC-SHA256 of the raw body, no padding>`.
export function verifySignature(header, secret, rawBody) {
  if (!secret || typeof header !== 'string') return false
  const given = header.split(',').find((part) => part.trim().startsWith('v='))
  if (!given) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('base64url'))
  const actual = Buffer.from(given.trim().slice(2))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

// The status the app shows for each account event; other events change nothing.
const STATUS_OF_EVENT = {
  'integrated_account:active': 'active',
  'integrated_account:reactivated': 'active',
  'integrated_account:authentication_error': 'reconnect',
  'integrated_account:stale': 'reconnect',
}

export async function handleEvent(event, { store, tenantId }) {
  if (!(await store.firstDelivery(event.id))) return 'duplicate'
  const account = event.payload
  if (event.event === 'integrated_account:deleted' && account?.id) {
    await store.remove(account.id)
    await store.save()
    return 'removed'
  }
  const status = STATUS_OF_EVENT[event.event]
  if (!status || !account?.id || account.tenant_id !== tenantId) {
    await store.save()
    return 'ignored'
  }
  await store.upsert(storedAccount(account, status))
  return status
}
