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

// Each contact's reminder notes, newest first: Map<contactId, [{ id, text, at }]>.
// Reads the contact's own newest notes by id, so a portal with many notes
// still shows today's reminder. Only the contacts given are read.
export async function readReminderNotes(truto, accountId, contacts, { concurrency = 4 } = {}) {
  const jobs = contacts.flatMap((contact) => newestNoteIds(contact.noteIds).map((noteId) => ({ contactId: contact.id, noteId })))
  const byContact = new Map(contacts.map((c) => [c.id, []]))
  let next = 0
  async function worker() {
    while (next < jobs.length) {
      const { contactId, noteId } = jobs[next++]
      const note = readHubSpotNote(
        await truto.get(`/proxy/notes/${encodeURIComponent(noteId)}`, {
          integrated_account_id: accountId,
          properties: 'hs_note_body,hs_timestamp',
        })
      )
      if (isReminderNote(note.text)) byContact.get(contactId).push(note)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker))
  for (const notes of byContact.values()) notes.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return byContact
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
