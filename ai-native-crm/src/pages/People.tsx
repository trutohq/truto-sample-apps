// People: everyone in HubSpot plus the people suggested from email and
// meetings, each with their emails and meetings. Long lists show a page at a time.
import { useMemo, useState } from 'react'
import { AddContactButton } from '@/components/AddContactButton'
import { NoteForm } from '@/components/NoteForm'
import { Empty, ErrorBox, formatDay, formatTime, Loading, Problems } from '@/components/states'
import { usePeople } from '@/lib/hooks'
import type { Person } from '@/lib/types'

export const PAGE_SIZE = 100

export function People() {
  const people = usePeople()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const all = people.data?.people
  const matching = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!all || !q) return all || []
    return all.filter((p) => [p.name, p.email, p.company].some((x) => x?.toLowerCase().includes(q)))
  }, [all, query])

  if (people.isPending) return <Loading />
  if (people.isError) return <ErrorBox error={people.error} onRetry={() => people.refetch()} />
  const data = people.data

  return (
    <div className="space-y-4">
      <Problems meta={data} />
      {data.people.length === 0 ? (
        <Empty>No people yet. Connect HubSpot, Gmail or Google Calendar on the Connections page.</Empty>
      ) : (
        <>
          <label className="block text-sm">
            Search people
            <input
              type="search"
              className="mt-1 block w-full max-w-sm rounded border border-gray-300 p-2"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setShown(PAGE_SIZE)
              }}
            />
          </label>
          <p className="text-sm text-gray-600">
            {matching.length === data.people.length ? `${data.people.length} people` : `${matching.length} of ${data.people.length} people`}
          </p>
          {matching.length === 0 && <Empty>No one matches "{query}".</Empty>}
          <ul className="divide-y divide-gray-200">
            {matching.slice(0, shown).map((p) => (
              <PersonRow key={p.key} person={p} hubspotRead={data.connected.hubspot} />
            ))}
          </ul>
          {matching.length > shown && (
            <button type="button" className="rounded border border-gray-400 px-3 py-1 text-sm" onClick={() => setShown(shown + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, matching.length - shown)} more
            </button>
          )}
        </>
      )}
    </div>
  )
}

// When HubSpot was not read, nobody can tell who is in it: the row says
// neither, and offers no Add (the banner above says why).
function PersonRow({ person: p, hubspotRead }: { person: Person; hubspotRead: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="py-2 text-sm">
      <div className="flex items-center justify-between gap-4">
        <button type="button" className="text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="font-medium">{p.name}</span>
          <span className="text-gray-600">
            {p.email && p.email !== p.name ? ` · ${p.email}` : ''}
            {p.company ? ` · ${p.company}` : ''}
          </span>
          <span className="block text-gray-600">
            {hubspotRead ? (p.inHubSpot ? 'In HubSpot · ' : 'Not in HubSpot · ') : ''}Last touch {formatDay(p.lastTouch)}
            {p.nextMeeting ? ` · Next meeting ${formatTime(p.nextMeeting.start)}` : ''}
          </span>
        </button>
        {hubspotRead && !p.inHubSpot && p.email && <AddContactButton email={p.email} />}
      </div>
      {open && (
        <div className="mt-2 space-y-2 pl-4">
          <div>
            <h3 className="font-medium">Emails</h3>
            {p.emails.length === 0 ? (
              <Empty>No email in the last 30 days.</Empty>
            ) : (
              <ul>
                {p.emails.slice(0, 20).map((e) => (
                  <li key={`${e.id}-${e.direction}`}>
                    {formatDay(e.at)} · {e.direction === 'sent' ? 'You wrote' : 'They wrote'}: {e.subject || '(no subject)'}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="font-medium">Meetings</h3>
            {p.meetings.length === 0 ? (
              <Empty>No meeting in the last 30 days or the next 7.</Empty>
            ) : (
              <ul>
                {p.meetings.map((m) => (
                  <li key={m.id}>
                    {formatTime(m.start)} · {m.title}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {p.contactId && <NoteForm target="contact" id={p.contactId} label={p.name} />}
        </div>
      )}
    </li>
  )
}
