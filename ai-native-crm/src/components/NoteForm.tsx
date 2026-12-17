// "Add note" on a contact or a deal. The button is off while the note is sent,
// and the server sends the same note once even after a double click.
import { useState } from 'react'
import { useAddNote } from '@/lib/hooks'
import { ErrorBox } from './states'

export function NoteForm({ target, id, label }: { target: 'contact' | 'deal'; id: string; label: string }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const note = useAddNote()

  if (!open) {
    return (
      <button type="button" className="text-sm underline" onClick={() => setOpen(true)}>
        Add note
      </button>
    )
  }
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim() || note.isPending) return
        note.mutate({ target, id, text }, { onSuccess: () => setText('') })
      }}
    >
      <label className="block text-sm">
        Note for {label}
        <textarea
          className="mt-1 block w-full rounded border border-gray-300 p-2"
          rows={3}
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" className="rounded border border-gray-400 px-3 py-1 text-sm" disabled={note.isPending || !text.trim()}>
          {note.isPending ? 'Saving…' : 'Save note to HubSpot'}
        </button>
        <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>
          Close
        </button>
        {note.isSuccess && !text && <span className="text-sm text-green-700">Saved to HubSpot.</span>}
      </div>
      {note.isError && <ErrorBox error={note.error} />}
    </form>
  )
}
