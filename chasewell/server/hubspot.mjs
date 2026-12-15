// HubSpot through Truto's Proxy API: contacts, their reminder notes, and the
// note "Mark as reminded" writes. The Proxy API returns HubSpot's own shapes.
import { isReminderNote, plainNoteText } from '../shared/reminder.mjs'

export const MAX_RECORDS = 1000

// HubSpot returns only email, firstname and lastname unless asked for more.
// associations=notes adds the ids of each contact's notes.
const CONTACT_PROPERTIES = 'email,firstname,lastname,company,phone,jobtitle'

// How many of each contact's newest notes are read for the reminder history.
export const NOTES_PER_CONTACT = 5

// HubSpot's own association type for a note on a contact ("note_to_contact").
const NOTE_TO_CONTACT = 202

const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)

export function readContacts(truto, accountId) {
  return truto.listAll(
    '/proxy/contacts',
    { integrated_account_id: accountId, limit: 100, properties: CONTACT_PROPERTIES, associations: 'notes' },
    { max: MAX_RECORDS }
  )
}

// One contact, with the ids of its notes, read again now.
export async function readContact(truto, accountId, contactId) {
  const contact = await truto.get(`/proxy/contacts/${encodeURIComponent(contactId)}`, {
    integrated_account_id: accountId,
    properties: CONTACT_PROPERTIES,
    associations: 'notes',
  })
  return readHubSpotContact(contact)
}

// { id, properties: {...}, associations: { notes: { results: [{ id, type }] } } }
export function readHubSpotContact(contact) {
  const p = contact?.properties || {}
  const name = [p.firstname, p.lastname].filter(Boolean).join(' ')
  const noteIds = (contact?.associations?.notes?.results || []).map((r) => String(r.id))
  return {
    id: String(contact?.id ?? ''),
    name: name || p.email || `Contact ${contact?.id}`,
    firstName: p.firstname || null,
    email: lower(p.email),
    company: p.company || null,
    phone: p.phone || null,
    jobTitle: p.jobtitle || null,
    noteIds: [...new Set(noteIds)],
  }
}

// { id, properties: { hs_note_body, hs_timestamp } }
export function readHubSpotNote(note) {
  const p = note?.properties || {}
  return { id: String(note?.id ?? ''), text: plainNoteText(p.hs_note_body), at: p.hs_timestamp || note?.createdAt || null }
}

// The newest note ids first. HubSpot gives new records higher ids.
export function newestNoteIds(noteIds, count = NOTES_PER_CONTACT) {
  // Compares the ids as whole numbers of any length: longer is larger.
  return [...noteIds].sort((a, b) => b.length - a.length || b.localeCompare(a)).slice(0, count)
}

// HubSpot reads at most 100 records in one batch read.
export const NOTES_PER_BATCH = 100
const NOTE_PROPERTIES = ['hs_note_body', 'hs_timestamp']

// The notes of one batch read, by id. HubSpot answers `{ status, results,
// errors? }`; a bare array is taken too, in case Truto unwraps `results`.
// Any other shape throws, so its notes count as not loaded, never as "no reminders".
function batchNotes(answer) {
  const results = Array.isArray(answer) ? answer : Array.isArray(answer?.results) ? answer.results : null
  if (!results) throw new Error(`The batch read of notes answered an unexpected shape: ${answer === null ? 'null' : typeof answer}`)
  return new Map(results.map((note) => [String(note?.id ?? ''), note]))
}

// Each contact's reminder notes, newest first, and the contacts whose notes
// could not all be read: { notes: Map<contactId, [{ id, text, at }]>, missing: Set<contactId> }.
// Reads each contact's own newest notes by id, so a portal with many notes
// still shows today's reminder. Only the contacts given are read. A failed
// note read leaves that note out and its contact in `missing`: it never
// fails the page.
export async function readReminderNotes(truto, accountId, contacts, { concurrency = 4, log = console.log } = {}) {
  const jobs = contacts.flatMap((contact) => newestNoteIds(contact.noteIds).map((noteId) => ({ contactId: contact.id, noteId })))
  const byContact = new Map(contacts.map((c) => [c.id, []]))
  const missing = new Set()
  const keep = ({ contactId }, raw) => {
    const note = readHubSpotNote(raw)
    if (isReminderNote(note.text)) byContact.get(contactId).push(note)
  }

  // One POST /proxy/notes-batch-read per 100 notes. It only reads, so it may be sent again after an outage.
  let batchMissing = false
  for (let start = 0; start < jobs.length && !batchMissing; start += NOTES_PER_BATCH) {
    const batch = jobs.slice(start, start + NOTES_PER_BATCH)
    let found
    try {
      found = batchNotes(
        await truto.post(
          '/proxy/notes-batch-read',
          { properties: NOTE_PROPERTIES, inputs: batch.map((job) => ({ id: job.noteId })) },
          { query: { integrated_account_id: accountId }, safeToRepeat: true }
        )
      )
    } catch (error) {
      // Truto itself (not HubSpot) refuses the batch read, for example when the
      // environment's HubSpot has no notes-batch-read resource: read the notes
      // one by one, as before.
      if ((error?.status === 400 || error?.status === 404) && !error.remote) {
        batchMissing = true
        break
      }
      log(`Could not read ${batch.length} HubSpot notes for account ${accountId}: ${error.message}`)
      for (const job of batch) missing.add(job.contactId)
      continue
    }
    for (const job of batch) {
      const raw = found.get(job.noteId)
      // A note HubSpot did not return (deleted, or in `errors`) is left out.
      if (raw) keep(job, raw)
      else missing.add(job.contactId)
    }
  }

  if (batchMissing) {
    for (const contact of contacts) byContact.set(contact.id, [])
    missing.clear()
    let next = 0
    async function worker() {
      while (next < jobs.length) {
        const job = jobs[next++]
        try {
          keep(job, await truto.get(`/proxy/notes/${encodeURIComponent(job.noteId)}`, { integrated_account_id: accountId, properties: NOTE_PROPERTIES.join(',') }))
        } catch (error) {
          log(`Could not read HubSpot note ${job.noteId} for account ${accountId}: ${error.message}`)
          missing.add(job.contactId)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker))
  }
  for (const notes of byContact.values()) notes.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return { notes: byContact, missing }
}

// One note on the contact. `idempotencyKey` makes a repeat of the same
// reminder return the first note instead of writing a second one.
export async function writeReminderNote(truto, accountId, { contactId, text, timestamp, idempotencyKey }) {
  const created = await truto.post(
    '/proxy/notes',
    {
      properties: { hs_timestamp: timestamp, hs_note_body: text },
      associations: [
        {
          to: { id: contactId },
          types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: NOTE_TO_CONTACT }],
        },
      ],
    },
    { query: { integrated_account_id: accountId }, idempotencyKey }
  )
  return readHubSpotNote(created)
}
