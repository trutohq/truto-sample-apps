// "Apply selected": writes the ticked changes of a stored proposal, and
// nothing else.
// - Only ids the page ticked; the values come from the stored proposal.
// - The deal is read again first. A field that changed in the CRM since the
//   summary is not written, and its row says so.
// - All ticked deal fields go in one update; each new contact is one create.
// - Each write has an idempotency key made of the meeting, the proposal and
//   the exact fields and values it sends: two different sets never share one.
// Answers one result per ticked change: { id, ok, error? }.
import { sameValue } from './crm/fields.mjs'

export const staleMessage = (label, crmLabel) => `The deal's ${label.toLowerCase()} changed in ${crmLabel} since the summary. Write the summary again.`

// `once(baseKey, write)` runs a write at most once at a time and keeps its
// key until a known failure (see app.mjs). `keyOf(...parts)` hashes.
export async function applyChanges({ crm, proposal, deal, ids, meetingKey, once, keyOf, now = Date.now() }) {
  const wanted = new Set(ids)
  const ticked = proposal.changes.filter((c) => wanted.has(c.id))
  const results = new Map()
  const applied = (change) => {
    proposal.applied[change.id] = { at: new Date(now).toISOString() }
    results.set(change.id, { id: change.id, ok: true })
  }
  const failed = (change, error) => results.set(change.id, { id: change.id, ok: false, error })

  const todo = ticked.filter((c) => {
    if (!proposal.applied[c.id]) return true
    results.set(c.id, { id: c.id, ok: true, already: true })
    return false
  })

  const fields = todo.filter((c) => c.field !== 'contact')
  if (fields.length) {
    // A failed read stops here: the whole request answers with its sentence.
    const current = await crm.readDeal(proposal.dealId)
    const fresh = []
    for (const c of fields) {
      if (sameValue(c.field, current[c.field], c.before)) fresh.push(c)
      else if (sameValue(c.field, current[c.field], c.after)) {
        // The CRM has the proposed value already, for example after a write
        // that reached the CRM but whose answer was lost: applied, not stale.
        applied(c)
        results.set(c.id, { id: c.id, ok: true, already: true })
      } else failed(c, staleMessage(c.label, crm.label))
    }
    if (fresh.length) {
      const sorted = [...fresh].sort((a, b) => a.field.localeCompare(b.field))
      const values = Object.fromEntries(sorted.map((c) => [c.field, c.after]))
      const baseKey = `mn-deal-${keyOf(meetingKey, proposal.id, ...sorted.map((c) => `${c.field}=${JSON.stringify(c.after)}`))}`
      try {
        await once(baseKey, (key) => crm.updateDeal(proposal.dealId, values, key))
        for (const c of fresh) applied(c)
      } catch (error) {
        for (const c of fresh) failed(c, error.message)
      }
    }
  }

  for (const c of todo.filter((x) => x.field === 'contact')) {
    const baseKey = `mn-contact-${keyOf(meetingKey, proposal.id, c.after.email)}`
    try {
      await once(baseKey, (key) => crm.createContact(deal, c.after, key))
      applied(c)
    } catch (error) {
      failed(c, error.message)
    }
  }

  return ticked.map((c) => results.get(c.id))
}
