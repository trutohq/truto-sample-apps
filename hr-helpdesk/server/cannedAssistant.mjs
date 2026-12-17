// The assistant for `npm run demo` and the tests: no AI, no key. It picks a
// tool by keywords, with the same tools and rules as the real one, so the
// demo shows the whole flow: balances, handbook answers with their source,
// and questions sent to HR.
import { HR_REASONS } from './assistant.mjs'
import { SAY } from './errors.mjs'
import { isPayQuestion } from './rules.mjs'

const LEAVE_BALANCE = /\b(?:how many|left|remaining|balance|balances|have i got|do i have)\b/i
const LEAVE = /\b(?:leave|holiday|holidays|vacation|days off|time off|pto|sick days?)\b/i
const PERSON = /\b(?:speak|talk|human|person|someone|call me|contact hr)\b/i

const plural = (n, unit) => `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`

export function createCannedAssistant() {
  return {
    async answer({ question, tools }) {
      // Same rule as the AI's prompt: any amount of pay goes to HR.
      if (isPayQuestion(question)) {
        await tools.handToHr(HR_REASONS.pay, question)
        return { answer: SAY.pay, source: null, sentToHr: true }
      }
      if (PERSON.test(question)) {
        await tools.handToHr(HR_REASONS.asked_for_hr, question)
        return { answer: SAY.askedForHr, source: null, sentToHr: true }
      }
      if (LEAVE.test(question) && LEAVE_BALANCE.test(question)) {
        const balances = await tools.myTimeOff()
        if (!balances.length) return { answer: 'BambooHR has no time-off balances for you.', source: null, sentToHr: false }
        // "Sick" reads as "sick leave"; "Vacation" stays as it is.
        const kind = (type) => (/leave|vacation|holiday|pto/i.test(type) ? type : `${type} leave`).toLowerCase()
        const parts = balances.map((b) => `${plural(b.balance, b.units)} of ${kind(b.type)}`)
        const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
        return { answer: `You have ${list} left.`, source: null, sentToHr: false }
      }
      const hits = await tools.searchHandbook(question)
      if (!hits.length) {
        await tools.handToHr(HR_REASONS.no_policy, question)
        return { answer: SAY.noPolicy, source: null, sentToHr: true }
      }
      return { answer: hits[0].excerpt, source: { title: hits[0].title, url: hits[0].url }, sentToHr: false }
    },
  }
}
