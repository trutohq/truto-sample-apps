// How the teammate hears Slack: it reads the channels in SLACK_CHANNELS
// every SLACK_POLL_SECONDS through Truto and answers messages that mention
// it. Polling needs no public address and no Slack events setup, which keeps
// the sample simple; a production app would take Slack's Events API instead.
//
// Each poll:
// 1. reads each channel's messages of the last SLACK_THREAD_DAYS days. Thread
//    replies are not in that list: their first message shows reply_count and
//    latest_reply. A mention there is answered.
// 2. reads a thread's replies only when its latest_reply changed since the
//    last poll. A mention in a reply is answered. A thread whose first
//    message is older than the window is not seen: that is on purpose, to
//    keep the calls down (README, "What it costs").
//
// Answers never post by themselves: each one waits on the Activity page for
// the person who runs the teammate to press Confirm (actions.mjs).
//
// Slack limits reads. An internal app (your own workspace) may read about 50
// times a minute. A commercially distributed app outside the Slack
// Marketplace may read history and replies once a minute, 15 messages at a
// time (Slack's rule of 29 May 2025). In distributed mode the listener makes
// at most one read a minute, round-robin over channels and changed threads.
import { listChannels, listUsers, botUserId, readHistory, readThreadPage, slackCode } from './apps/slack.mjs'
import { plainError } from './plainError.mjs'
import { plural, slackPlain } from './text.mjs'
import { TrutoApiError } from './truto.mjs'

export const DISTRIBUTED_GAP_MS = 60_000
export const DISTRIBUTED_LIMIT = 15
export const FREE_PLAN_CALLS_A_MONTH = 25_000

// Slack ts: 10 digits, a dot, 6 digits. Same length, so strings compare in time order.
export const tsOf = (ms) => `${Math.floor(ms / 1000)}.000000`

// About how many Truto calls the listener makes a day, before thread replies.
export function callsPerDay({ channels, pollSeconds, mode }) {
  const polls = Math.round(86400 / pollSeconds)
  const reads = channels * polls
  return mode === 'distributed' ? Math.min(reads, 1440) : reads
}

export function createListener({ config, truto, store, now = () => Date.now(), log = console.log, slackAccount, answerMention }) {
  const settings = config.slack
  const distributed = settings.mode === 'distributed'
  const perDay = callsPerDay({ channels: settings.channels.length, pollSeconds: settings.pollSeconds, mode: settings.mode })

  let setupFor = null // the Slack account the channels, users and bot id were read for
  let channels = [] // { id, name, problem }
  let users = {}
  let bot = null
  let queue = []
  let pausedUntil = 0
  let lastRead = 0
  let stopped = null // a sentence: polling stays off until resume()
  let problem = null // the last poll's error, as a sentence
  let threads = [] // recent threads, for the Chat page's "Thread" list
  let running = null
  let timer = null

  const channelName = (id) => channels.find((c) => c.id === id)?.name || null

  function status() {
    const names = settings.channels.map((c) => `#${c}`).join(', ')
    const base = { mode: settings.mode, channels: channels.length ? channels.map(({ id: _id, ...c }) => c) : settings.channels.map((name) => ({ name, problem: null })), callsPerDay: perDay }
    if (!settings.channels.length) return { ...base, state: 'off', sentence: 'Set SLACK_CHANNELS in the .env file to choose where the teammate listens.' }
    if (stopped) return { ...base, state: 'stopped', sentence: stopped }
    // A distributed app reads one channel or thread a minute: a mention waits
    // up to one minute for each read in line (at least one per channel).
    const listening = channels.filter((c) => c.id && !c.problem).length || settings.channels.length
    const reads = distributed ? Math.max(queue.length, listening) : 0
    const minutes = Math.ceil(Math.max(pausedUntil - now(), 0) / 60_000) + reads
    if (pausedUntil > now() || (distributed && minutes >= 2)) {
      return { ...base, state: 'limited', sentence: `Slack is limiting reads; answers can take ${plural(minutes, 'minute')}.` }
    }
    return { ...base, state: 'listening', sentence: `Listening in ${names} · about ${perDay.toLocaleString('en-US')} Truto calls a day`, problem }
  }

  // Stops polling until the person presses "Start listening again" (or restarts).
  function stop(sentence) {
    stopped = sentence
    queue = []
    log(`Slack listener stopped: ${sentence}`)
  }

  async function setup(account) {
    if (setupFor === account.id) return
    bot = await botUserId(truto, account.id)
    // users:read is optional: without it, replies name people by their Slack id.
    users = await listUsers(truto, account.id).catch((error) => {
      log(`Could not read Slack's people: ${error.message}`)
      return {}
    })
    const all = await listChannels(truto, account.id)
    channels = settings.channels.map((name) => {
      const found = all.find((c) => c.name.toLowerCase() === name)
      if (!found) return { id: null, name, problem: `The teammate can't see #${name}. Check the name in SLACK_CHANNELS, or invite @teammate to it.` }
      return { id: found.id, name: found.name, problem: found.isMember ? null : `Invite @teammate to #${found.name}: it reads only channels it is in.` }
    })
    setupFor = account.id
    await store.update((data) => {
      data.slack[account.id] ||= { startTs: tsOf(now()), threads: {}, handled: {} }
    })
  }

  async function poll() {
    if (running) return running
    running = pollOnce().finally(() => (running = null))
    return running
  }

  async function pollOnce() {
    if (stopped || !settings.channels.length || now() < pausedUntil) return
    const account = await slackAccount()
    if (!account) {
      problem = null
      setupFor = null
      return
    }
    try {
      await setup(account)
      const listening = channels.filter((c) => c.id && !c.problem)
      if (!queue.length) queue = listening.map((c) => ({ type: 'history', channel: c.id }))
      while (queue.length) {
        if (distributed && lastRead && now() - lastRead < DISTRIBUTED_GAP_MS) break
        const job = queue[0]
        lastRead = now()
        try {
          await (job.type === 'history' ? readChannel(account, job) : readReplies(account, job))
          queue.shift()
        } catch (error) {
          if (!(error instanceof TrutoApiError)) throw error
          const code = slackCode(error)
          if (code === 'not_in_channel' || code === 'channel_not_found') {
            const c = channels.find((x) => x.id === job.channel)
            if (c) c.problem = `Invite @teammate to #${c.name}: it reads only channels it is in.`
            queue.shift()
            continue
          }
          throw error
        }
        if (distributed) break
      }
      problem = null
    } catch (error) {
      if (!(error instanceof TrutoApiError)) {
        problem = 'Something went wrong while reading Slack. The teammate tries again at the next check.'
        log(`Slack listener: ${error.stack || error.message}`)
        return
      }
      const plain = plainError(error, 'Slack')
      if (error.status === 429 && plain.code === 'app_busy') {
        // Slack said ratelimited: wait as long as it says, then go on where it stopped.
        pausedUntil = now() + (error.retryAfterMs || 60_000)
        log(`Slack is limiting reads: waiting ${Math.ceil((pausedUntil - now()) / 1000)} s`)
        return
      }
      // A plan limit, a refused token or a signed-out account: polling again
      // every minute would only spend calls. Stop and say why.
      if (['plan_limit', 'truto_token', 'app_signed_out', 'missing_scope'].includes(plain.code)) {
        setupFor = null
        return stop(plain.error)
      }
      problem = plain.error
      log(`Slack listener: ${error.message}`)
    }
  }

  const readOptions = () => (distributed ? { limit: DISTRIBUTED_LIMIT, max: DISTRIBUTED_LIMIT, retryRateLimit: false } : { retryRateLimit: false })

  async function readChannel(account, { channel }) {
    const windowStart = tsOf(now() - settings.threadDays * 86_400_000)
    const messages = await readHistory(truto, account.id, channel, { oldest: windowStart, ...readOptions() })
    const state = (await store.load()).slack[account.id]
    const mentions = []
    for (const m of messages) {
      const parent = !m.threadTs || m.threadTs === m.ts
      if (!parent) continue
      if (isMention(m) && m.ts > state.startTs && !state.handled[`${channel}|${m.ts}`]) {
        // A new message with no replies is the whole thread. A distributed app
        // answers from what it read: one more read would wait a minute.
        mentions.push({ message: m, threadTs: m.ts, thread: m.replyCount === 0 || distributed ? [m] : null })
      }
      if (m.replyCount > 0 && m.latestReply) {
        const key = `${channel}|${m.ts}`
        const seen = state.threads[key]
        if (seen === m.latestReply) continue
        if (seen === undefined && m.latestReply <= state.startTs) {
          // Replies from before the teammate started: not answered.
          await store.update((data) => (data.slack[account.id].threads[key] = m.latestReply))
          continue
        }
        if (!queue.some((j) => j.type === 'replies' && j.channel === channel && j.ts === m.ts)) {
          queue.push({ type: 'replies', channel, ts: m.ts, latestReply: m.latestReply, after: seen && seen > state.startTs ? seen : state.startTs })
        }
      }
    }
    threads = [
      ...threads.filter((t) => t.channel !== channel),
      ...messages
        .filter((m) => !m.threadTs || m.threadTs === m.ts)
        .map((m) => ({
          channel,
          channelName: channelName(channel),
          ts: m.ts,
          text: clip(slackPlain(m.text, { users, botUserId: bot }), 120),
          user: users[m.user] || m.user,
          replyCount: m.replyCount,
          replies: m.replyCount ? plural(m.replyCount, 'reply', 'replies') : null,
        })),
    ]
      .sort((a, b) => (a.ts < b.ts ? 1 : -1))
      .slice(0, 50)
    for (const { message, threadTs, thread } of mentions) await handle(account, channel, message, threadTs, thread)
    await prune(account, windowStart)
  }

  async function readReplies(account, job) {
    const { channel, ts, latestReply, after, more: continued } = job
    // An internal app reads the whole thread, so the answer sees all of it. A
    // distributed app reads only the new replies (15 at most a minute): the
    // answer sees the thread's first message and those replies. A read that
    // goes on where the last one stopped also starts after `after`.
    const { messages, more } = await readThreadPage(truto, account.id, channel, ts, { ...(distributed || continued ? { oldest: after } : {}), ...readOptions() })
    const state = (await store.load()).slack[account.id]
    for (const m of messages) {
      if (m.ts === ts || m.ts <= after) continue
      if (isMention(m) && !state.handled[`${channel}|${m.ts}`]) await handle(account, channel, m, ts, messages)
    }
    // Seen: only up to the newest reply this read got. When it stopped at its
    // limit, the next read of this thread goes on from there.
    const read = messages.reduce((max, m) => (m.ts !== ts && m.ts > max ? m.ts : max), after)
    const newest = more ? read : read > latestReply ? read : latestReply
    await store.update((data) => (data.slack[account.id].threads[`${channel}|${ts}`] = newest))
    if (more && read > after) queue.push({ ...job, after: read, more: true })
  }

  const isMention = (m) => Boolean(bot) && m.user !== bot && !m.botId && m.text.includes(`<@${bot}>`)

  // `thread`: the thread's messages when the listener read them already, so
  // the answer needs no second read of the same thread.
  async function handle(account, channel, message, threadTs, thread = null) {
    await store.update((data) => (data.slack[account.id].handled[`${channel}|${message.ts}`] = true))
    try {
      await answerMention({ account, channel, channelName: channelName(channel), threadTs, message, thread, users, botUserId: bot })
    } catch (error) {
      log(`Could not answer a Slack mention: ${error.message}`)
    }
  }

  // Forgets threads and mentions older than the window, so the file stays small.
  async function prune(account, windowStart) {
    await store.update((data) => {
      const s = data.slack[account.id]
      for (const key of Object.keys(s.handled)) if (key.split('|')[1] < windowStart) delete s.handled[key]
      for (const key of Object.keys(s.threads)) if (key.split('|')[1] < windowStart) delete s.threads[key]
    })
  }

  return {
    poll,
    status,
    threads: () => threads,
    channelName,
    users: () => users,
    botUserId: () => bot,
    // Where a mention can be answered: only the channels it listens in.
    listensIn: (channel) => channels.some((c) => c.id === channel && !c.problem),
    start() {
      if (timer || !settings.channels.length) return
      log(
        `Listening in ${settings.channels.map((c) => `#${c}`).join(', ')}, every ${settings.pollSeconds} s (${settings.mode} Slack app). ` +
          `About ${perDay.toLocaleString('en-US')} Truto calls a day, about ${(perDay * 30).toLocaleString('en-US')} a month, plus one for each thread with new replies. ` +
          `Truto's free plan includes ${FREE_PLAN_CALLS_A_MONTH.toLocaleString('en-US')} calls a month.`
      )
      poll()
      timer = setInterval(poll, settings.pollSeconds * 1000)
      timer.unref?.()
    },
    close() {
      clearInterval(timer)
      timer = null
      return running || Promise.resolve()
    },
    // "Start listening again", and after Slack is connected, reconnected or disconnected.
    reset() {
      stopped = null
      problem = null
      pausedUntil = 0
      setupFor = null
      queue = []
    },
  }
}

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
