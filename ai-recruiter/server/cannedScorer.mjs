// The sample scorer: used by `npm run demo` (always) and when no
// ANTHROPIC_API_KEY is set. It reads the same redacted input Claude would,
// and matches each must-have's key words against the profile:
// - every key word found: met; some: partly;
// - "no <word>", "not <word>", "without <word>" or "lacks <word>": not met;
// - nothing: no evidence.
// It is a stand-in to try the app with, not a judgement of anyone.
import { checkResults } from './scoring.mjs'

const STOP = new Set(
  'a an and or the of in on to for with at by from as is are be has have having years year experience strong good solid proven ability able work working using use plus least more than any some'.split(
    ' '
  )
)

export function keyWords(mustHave) {
  return [...new Set(String(mustHave).toLowerCase().split(/[^a-z0-9+#.]+/).map((w) => w.replace(/\.+$/, '')))].filter(
    (w) => w.length >= 2 && !STOP.has(w) && !/^[\d+#.]+$/.test(w)
  )
}

const has = (text, word) => new RegExp(`(?<![a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(text)
const denies = (text, word) => new RegExp(`\\b(?:no|not|without|lacks|never)\\s+(?:\\w+\\s+){0,2}${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(text)

function judge(mustHave, text) {
  const words = keyWords(mustHave)
  if (!words.length || !text) return { result: 'no_evidence', reason: 'The profile doesn\'t say.' }
  const denied = words.find((w) => denies(text, w))
  if (denied) return { result: 'not_met', reason: `The notes say no ${denied}.` }
  const found = words.filter((w) => has(text, w))
  if (found.length === words.length) return { result: 'met', reason: `The profile mentions ${found.join(', ')}.` }
  if (found.length) return { result: 'partly', reason: `The profile mentions ${found.join(', ')}, not ${words.filter((w) => !found.includes(w)).join(', ')}.` }
  return { result: 'no_evidence', reason: 'The profile doesn\'t say.' }
}

export function createCannedScorer() {
  return {
    kind: 'sample',
    // Reads after "Scores by" and "by" on the screens.
    label: 'the sample scorer',
    async score(input) {
      const a = input.applicant
      const text = [a.position, a.company, ...a.tags, ...a.notes].join(' \n ').toLowerCase()
      const raw = { results: input.mustHaves.map((m, i) => ({ mustHave: i + 1, ...judge(m, text) })) }
      return { results: checkResults(raw, input.mustHaves), by: 'the sample scorer' }
    },
  }
}
