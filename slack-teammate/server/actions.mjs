// The writes the teammate wants to make, and the person's Confirm or Cancel.
// Nothing here writes until confirm(id) runs, and only the Confirm button on
// the teammate's own pages calls it: a write never happens on its own, from
// Slack, or from Claude.
import { randomBytes } from 'node:crypto'
import { createIssue as createJiraIssue } from './apps/jira.mjs'
import { createIssue as createLinearIssue } from './apps/linear.mjs'
import { postMessage } from './apps/slack.mjs'
import { AppError } from './errors.mjs'
import { plainError } from './plainError.mjs'
import { neverSent, TrutoApiError } from './truto.mjs'

const newId = () => `act_${randomBytes(9).toString('base64url')}`

// What a person sees of an action. No account id: the page never needs one.
export function actionView(a) {
  const { accountId: _accountId, ...target } = a.target
  return {
    id: a.id,
    kind: a.kind,
    status: a.status,
    input: a.input,
    target,
    where: a.where,
    createdAt: a.createdAt,
    doneAt: a.doneAt || null,
    result: a.result || null,
    error: a.error || null,
  }
}

const what = (a) => (a.kind === 'create_issue' ? `File "${a.input.title}"` : `Post a reply in ${a.target.label.replace(/^Slack · /, '')}`)

export function createActions({ store, truto, now = () => Date.now(), log = console.log }) {
  const inFlight = new Map()

  const activity = (data, entry) => data.activity.unshift({ id: `ev_${randomBytes(6).toString('base64url')}`, at: new Date(now()).toISOString(), ...entry })

  async function create({ kind, input, target, where, conversationId = null }) {
    const action = { id: newId(), kind, status: 'pending', input, target, where, conversationId, createdAt: new Date(now()).toISOString(), keyNumber: 0 }
    await store.update((data) => {
      data.actions[action.id] = action
      activity(data, { where, app: target.app, what: what(action), result: 'waiting', actionId: action.id })
    })
    return action
  }

  async function get(id) {
    const action = (await store.load()).actions[id]
    if (!action) throw new AppError(404, 'There is no such action. It may have been cleared.', 'not_found')
    return action
  }

  // The outcome reaches the chat's next turn with Claude as a note (brain.mjs).
  const noteFor = (data, action, note) => {
    const conversation = action.conversationId && data.conversations[action.conversationId]
    if (conversation) conversation.notes = [...(conversation.notes || []), note]
  }

  async function write(action, key) {
    const t = action.target
    if (action.kind === 'post_message') return postMessage(truto, t.accountId, { channel: t.channel, text: action.input.text, threadTs: t.threadTs }, key)
    if (t.app === 'Jira') return createJiraIssue(truto, t.accountId, { projectKey: t.projectKey, issueType: t.issueType, ...action.input }, key)
    return createLinearIssue(truto, t.accountId, { teamId: t.teamId, ...action.input }, key)
  }

  async function run(id) {
    const action = await get(id)
    if (action.status === 'done') return action
    if (action.status === 'cancelled') throw new AppError(409, 'This was cancelled, so it can\'t be confirmed.', 'cancelled')
    // Truto keeps an answer under its idempotency key for 24 hours, an error
    // too: after a refused try, the next one sends a new key. After a try whose
    // answer never came, it sends the same key, so the app keeps one copy.
    const key = `slack-teammate-${action.id}${action.keyNumber ? `-r${action.keyNumber}` : ''}`
    try {
      const result = await write(action, key)
      return await store.update((data) => {
        const a = data.actions[id]
        Object.assign(a, { status: 'done', doneAt: new Date(now()).toISOString(), result, error: null })
        const done = a.kind === 'create_issue' ? `Filed ${result.key}` : 'Posted'
        activity(data, { where: a.where, app: a.target.app, what: `${done}: ${a.kind === 'create_issue' ? a.input.title : a.target.label.replace(/^Slack · /, '')}`, result: 'done', actionId: id })
        noteFor(data, a, a.kind === 'create_issue' ? `The person confirmed, and the issue "${a.input.title}" was filed as ${result.key}.` : 'The person confirmed, and the Slack message was posted.')
        return a
      })
    } catch (error) {
      if (!(error instanceof TrutoApiError)) throw error
      const unconfirmed = error.network && !neverSent(error.cause)
      const app = action.target.app
      const plain = unconfirmed
        ? {
            error: `Couldn't confirm it reached ${app}. Press Confirm again: the teammate sends the same request, so ${app} keeps one copy.`,
            code: 'unconfirmed',
            details: error.message,
          }
        : plainError(error, app)
      log(`Truto error: ${error.message}`)
      await store.update((data) => {
        const a = data.actions[id]
        a.error = { error: plain.error, code: plain.code }
        if (!unconfirmed) a.keyNumber = (a.keyNumber || 0) + 1
        activity(data, { where: a.where, app, what: what(a), result: 'failed', detail: plain.error, actionId: id })
      })
      const verb = action.kind === 'create_issue' ? `Couldn't file the issue in ${app}.` : 'Couldn\'t post to Slack.'
      throw new AppError(502, unconfirmed ? plain.error : `${verb} ${plain.error}`, plain.code, plain.details)
    }
  }

  return {
    create,
    get,
    async pending() {
      const data = await store.load()
      return Object.values(data.actions)
        .filter((a) => a.status === 'pending')
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    },
    // A double click waits for the first write instead of starting a second.
    confirm(id) {
      if (!inFlight.has(id)) inFlight.set(id, run(id).finally(() => inFlight.delete(id)))
      return inFlight.get(id)
    },
    async cancel(id) {
      if (inFlight.has(id)) throw new AppError(409, 'This is being done right now, so it can\'t be cancelled.', 'running')
      const action = await get(id)
      if (action.status === 'cancelled') return action
      if (action.status === 'done') throw new AppError(409, 'This is done already, so it can\'t be cancelled.', 'done')
      return store.update((data) => {
        const a = data.actions[id]
        Object.assign(a, { status: 'cancelled', doneAt: new Date(now()).toISOString() })
        activity(data, { where: a.where, app: a.target.app, what: what(a), result: 'cancelled', actionId: id })
        noteFor(data, a, a.kind === 'create_issue' ? `The person cancelled the issue "${a.input.title}"; it was not filed.` : 'The person cancelled the Slack message; it was not posted.')
        return a
      })
    },
    // Disconnect: what waits to be written to that account is cancelled, with
    // a row in the log and a note for the conversation, as cancel() does.
    // Answers how many were cancelled.
    async cancelForAccount(accountId) {
      return store.update((data) => {
        let count = 0
        for (const a of Object.values(data.actions)) {
          if (a.status !== 'pending' || a.target.accountId !== accountId) continue
          Object.assign(a, { status: 'cancelled', doneAt: new Date(now()).toISOString() })
          const detail = `${a.target.app} was disconnected`
          activity(data, { where: a.where, app: a.target.app, what: what(a), result: 'cancelled', detail, actionId: a.id })
          noteFor(data, a, a.kind === 'create_issue' ? `${detail}, so the issue "${a.input.title}" was cancelled; it was not filed.` : `${detail}, so the Slack message was cancelled; it was not posted.`)
          count++
        }
        return count
      })
    },
    activity,
  }
}
