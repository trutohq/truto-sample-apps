// Turns what Claude proposed into the checklist the page shows. Each change
// is checked here, on the server, and dropped with a reason when it fails:
// - the stage must be in the deal's pipeline, the amount over 0, the close
//   date a real YYYY-MM-DD, the next step at most 255 characters;
// - a contact needs an email, must not be in the CRM already, and in
//   Salesforce needs a last name and a deal with an account;
// - a change equal to the current value is not a change;
// - its "why" quote must really be in the transcript.
// What gets written later comes from here, never from the browser.
import { randomUUID } from 'node:crypto'
import { FIELD_LABELS, MAX_NEXT_STEP, isRealDate, normalize, sameValue } from './crm/fields.mjs'

export const QUOTE_NOT_FOUND = 'Quote not found in the transcript'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Lower case, one space for any run of white space, curly quotes made plain.
export function flatten(text) {
  return String(text ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// True when the quote, without its own quote marks or "...", is in the transcript.
export function quoteInTranscript(quote, transcript) {
  const q = flatten(quote)
    .replace(/^["'\s.…]+|["'\s.…]+$/g, '')
    .trim()
  return q.length > 0 && flatten(transcript).includes(q)
}

const AI_FIELD = { stage: 'stage', amount: 'amount', closeDate: 'close_date', nextStep: 'next_step' }

// `output` is Claude's checked answer; `deal` the deal as read now (or null);
// `stages` the stages of the deal's pipeline; `knownEmails` every contact
// email in the CRM; `crm` the adapter (label, contactsOnDeal, needsLastName).
export function buildProposal({ output, transcript, deal, stages = [], knownEmails = [], crm, crmAccountId, now = Date.now() }) {
  const changes = []
  const dropped = []
  const stageLabel = (id) => stages.find((s) => s.id === id)?.label || id
  const drop = (label, reason) => dropped.push({ label, reason })

  if (deal) {
    for (const field of ['stage', 'amount', 'closeDate', 'nextStep']) {
      const proposed = output.changes?.[AI_FIELD[field]]
      if (!proposed) continue
      const label = FIELD_LABELS[field]
      let value = normalize[field](proposed.value)
      if (field === 'stage') {
        // Claude may give the label instead of the id.
        const stage = stages.find((s) => s.id === value) || stages.find((s) => flatten(s.label) === flatten(value))
        if (!stage) {
          drop(label, `"${proposed.value}" is not a stage of this deal's pipeline`)
          continue
        }
        value = stage.id
      }
      if (field === 'amount' && !(value > 0)) {
        drop(label, 'the amount must be more than 0')
        continue
      }
      if (field === 'closeDate' && !(typeof proposed.value === 'string' && isRealDate(proposed.value.trim()))) {
        drop(label, `"${proposed.value}" is not a date`)
        continue
      }
      if (field === 'nextStep' && (!value || value.length > MAX_NEXT_STEP)) {
        drop(label, `the next step must have 1 to ${MAX_NEXT_STEP} characters`)
        continue
      }
      if (sameValue(field, value, deal[field])) continue
      if (!quoteInTranscript(proposed.why, transcript)) {
        drop(label, QUOTE_NOT_FOUND)
        continue
      }
      changes.push({
        id: field,
        field,
        label,
        before: deal[field] ?? null,
        after: value,
        ...(field === 'stage' ? { beforeText: deal.stage ? stageLabel(deal.stage) : null, afterText: stageLabel(value) } : {}),
        why: proposed.why,
      })
    }

    const known = new Set(knownEmails.map((e) => e.toLowerCase()))
    const seen = new Set()
    for (const person of output.contacts || []) {
      const email = String(person.email || '').trim().toLowerCase()
      const name = [person.first_name, person.last_name].map((x) => String(x || '').trim()).filter(Boolean).join(' ')
      const label = crm.contactsOnDeal ? FIELD_LABELS.contact : `New contact on ${deal.accountName || 'the account'}`
      if (!EMAIL.test(email)) {
        drop(`${FIELD_LABELS.contact}: ${name || 'someone'}`, 'no email address')
        continue
      }
      if (known.has(email) || seen.has(email)) continue
      if (crm.needsLastName && !String(person.last_name || '').trim()) {
        drop(`${FIELD_LABELS.contact}: ${email}`, `${crm.label} needs a last name`)
        continue
      }
      if (!crm.contactsOnDeal && !deal.accountId) {
        drop(`${FIELD_LABELS.contact}: ${email}`, `the deal has no account in ${crm.label}`)
        continue
      }
      if (!quoteInTranscript(person.why, transcript)) {
        drop(`${FIELD_LABELS.contact}: ${email}`, QUOTE_NOT_FOUND)
        continue
      }
      seen.add(email)
      changes.push({
        id: `contact:${email}`,
        field: 'contact',
        label,
        before: null,
        after: { email, firstName: String(person.first_name || '').trim() || null, lastName: String(person.last_name || '').trim() || null },
        afterText: name ? `${name} <${email}>` : email,
        why: person.why,
      })
    }
  }

  return {
    id: randomUUID(),
    crmAccountId,
    dealId: deal?.id || null,
    createdAt: new Date(now).toISOString(),
    summary: output.summary,
    nextSteps: output.next_steps,
    risks: output.risks,
    changes,
    dropped,
    applied: {},
  }
}
