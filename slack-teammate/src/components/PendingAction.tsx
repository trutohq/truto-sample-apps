// A write the teammate wants to make: what and where, with Confirm and Cancel.
// Confirm is the only way anything reaches Slack, Jira or Linear.
import { useState } from 'react'
import { ErrorBox } from '@/components/states'
import { useDecide } from '@/lib/hooks'
import type { Action } from '@/lib/types'

export function PendingAction({ action: initial }: { action: Action }) {
  const decide = useDecide()
  const [action, setAction] = useState(initial)
  const run = (decision: 'confirm' | 'cancel') => decide.mutate({ id: action.id, decision }, { onSuccess: (r) => setAction(r.action) })
  const issue = action.kind === 'create_issue'
  return (
    <section id={action.id} aria-label={issue ? 'Issue to file' : 'Slack reply to post'} className="rounded border border-gray-400 p-3 text-sm">
      <p className="font-medium">{issue ? 'Issue to file' : 'Slack reply to post'}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-gray-600">{issue ? 'Files in' : 'Channel'}</dt>
        <dd className="break-words">{action.target.label}</dd>
        {action.target.inReplyTo && (
          <>
            <dt className="text-gray-600">In reply to</dt>
            <dd className="break-words">
              {action.target.inReplyTo.who}: {action.target.inReplyTo.text}
            </dd>
          </>
        )}
        {issue ? (
          <>
            <dt className="text-gray-600">Title</dt>
            <dd>{action.input.title}</dd>
            <dt className="text-gray-600">Description</dt>
            <dd className="whitespace-pre-wrap">{action.input.description}</dd>
          </>
        ) : (
          <>
            <dt className="text-gray-600">Message</dt>
            <dd className="whitespace-pre-wrap">{action.input.text}</dd>
          </>
        )}
      </dl>
      {action.status === 'pending' && (
        <div className="mt-3 flex gap-2">
          <button type="button" className="rounded border border-gray-700 px-3 py-1 font-medium" disabled={decide.isPending} onClick={() => run('confirm')}>
            {decide.isPending && decide.variables?.decision === 'confirm' ? 'Confirming…' : 'Confirm'}
          </button>
          <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={decide.isPending} onClick={() => run('cancel')}>
            Cancel
          </button>
        </div>
      )}
      {action.status === 'done' && (
        <p className="mt-2">
          {issue ? (
            <>
              Done:{' '}
              {action.result?.url ? (
                <a className="underline" href={action.result.url} target="_blank" rel="noreferrer">
                  {action.result.key}
                </a>
              ) : (
                action.result?.key
              )}
            </>
          ) : (
            'Done: posted in Slack'
          )}
        </p>
      )}
      {action.status === 'cancelled' && <p className="mt-2">Cancelled</p>}
      {decide.isError && (
        <div className="mt-2">
          <ErrorBox error={decide.error} />
        </div>
      )}
    </section>
  )
}
