// The rules that run before the AI sees a question. They are code, not a
// prompt, so no wording of a question gets past them.

// 1. Pay. Questions about an amount of pay go to HR, never to the AI: a wrong
// answer there costs someone money. Words are matched whole, so "taxi" or
// "repay" is not a pay word.
//
// Decision: a question only about *when* pay arrives (payday, pay dates) is
// not a dispute about an amount. It goes on to the handbook, whose "Pay and
// payroll dates" doc answers it. A question that also names an amount, a
// mistake or a shortfall still goes to HR.
//
// Decision: two policy uses of a pay word are allowed, and nothing else:
// - "paid" right next to a kind of leave, with only leave-kind words between
//   ("paid time off", "paid parental leave", "is sick leave fully paid?");
// - "pay for" / "pays for" followed by a work cost ("does the company pay for
//   a taxi?", "who pays for my laptop?"). Never "paid for".
//
// One rule closes the rest: a question with a pay word goes to HR when it
// names an amount, a mistake or a shortfall, or says the pay did not come
// (not, n't, never, yet, still). "I wasn't paid for my holiday" is a dispute
// about money owed, whatever else it says.
//
// Decision: the policy uses (and pay dates) count only in a general question
// about the policy: it starts with a question word, has no was/were/been/got/
// came, and has no my/our before the leave. "Was my sick leave paid?" and
// "My sick leave paid only half" are about the asker's own pay, so they go
// to HR. Every other question with a pay word goes to HR.
export const PAY_WORDS = [
  'pay', 'pays', 'paid', 'underpaid', 'overpaid', 'paycheck', 'paychecks', 'paycheque', 'paycheques', 'payroll', 'overtime', 'payday', 'paydays',
  'payslip', 'payslips', 'salary', 'salaries', 'wage', 'wages', 'deduction', 'deductions', 'deducted', 'tax', 'taxes', 'taxed', 'bonus', 'bonuses',
]
const PAY = new RegExp(`\\b(?:${PAY_WORDS.join('|')})\\b`, 'i')
const WHEN = /\b(?:when|what day|which day|dates?|payday|paydays|schedule|calendar)\b/i
const AMOUNT = /\b(?:how much|amount|short|shortfall|missing|wrong|less|more|error|mistake|incorrect|owed|owe|underpaid|overpaid|deducted|deduction|deductions|rate|raise|increase|bonus|bonuses|tax|taxes|taxed|overtime|not|cannot|never|yet|still)\b|n['’]t\b|[$£€]\s?\d/i
const LEAVE = String.raw`(?:leave|time off|holidays?|vacation|days? off|pto|sick days?)`
const LEAVE_KIND = String.raw`(?:parental|maternity|paternity|adoption|shared|sick|public|bank|annual|family|compassionate|bereavement|study|fully|partly|partially)`
const COST = String.raw`(?:taxis?|cabs?|trains?|bus|buses|flights?|tickets?|travel|hotels?|meals?|lunch|dinner|parking|mileage|fuel|laptops?|monitors?|chairs?|desks?|equipment|phones?|internet|courses?|training|books?|conferences?|visas?|relocation|uniforms?)`
const POLICY_USES = [
  new RegExp(String.raw`\bpaid\s+(?:${LEAVE_KIND}\s+){0,2}${LEAVE}\b`, 'gi'), // paid leave, paid parental leave, paid time off
  new RegExp(String.raw`\b${LEAVE}\s+(?:${LEAVE_KIND}\s+)?paid\b`, 'gi'), // is parental leave paid, is sick leave fully paid
  new RegExp(String.raw`\bpays?\s+for\s+(?:(?:a|an|the|my|our|your|any)\s+)?(?:\w+\s+)?${COST}\b`, 'gi'), // who covers a work cost
]

const GENERAL_START = /^\s*(?:is|are|does|do|how|what|who|when|will|can|which)\b/i
const PAST = /\b(?:was|were|been|got|came)\b/i
const OWN_LEAVE = new RegExp(String.raw`\b(?:my|our)\s+(?:\w+\s+){0,2}${LEAVE}\b`, 'i')
const isGeneral = (text) => GENERAL_START.test(text) && !PAST.test(text) && !OWN_LEAVE.test(text)

export function isPayQuestion(question) {
  const text = String(question || '')
  if (!PAY.test(text)) return false
  if (AMOUNT.test(text)) return true
  if (!isGeneral(text)) return true
  const rest = POLICY_USES.reduce((t, re) => t.replace(re, ' '), text)
  return PAY.test(rest) && !WHEN.test(rest)
}

// 2. Other people's details. The server already reads only the asker's own
// records (the AI's tools take no employee id), so this rule only gives a
// clear answer when a question names a colleague. It matches a colleague's
// full name, or their first name as a whole word, and skips the asker.
// A first name that is also a common word or a month (Will, May, Mark) only
// counts as part of a full name: "Will my vacation carry over?" names nobody.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wholeWord = (word) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu')
export const COMMON_WORD_NAMES = new Set(
  `january february march april may june july august september october november december
  will mark grace hope faith joy rose bill sue pat art guy ray rich frank sandy summer autumn dawn
  holly ivy iris amber ruby penny sunny miles drew chase page eve skip jack gene victor don rob sky
  storm crystal brook hunter cash king prince dean bob max`.split(/\s+/).filter(Boolean),
)

export function namedColleague(question, employees, askerId) {
  const text = String(question || '')
  if (!Array.isArray(employees)) return null
  const asker = employees.find((e) => e.id === askerId)
  const own = new Set([asker?.firstName, asker?.name].filter(Boolean).map((s) => s.toLowerCase()))
  for (const e of employees) {
    if (e.id === askerId) continue
    if (e.name && !own.has(e.name.toLowerCase()) && wholeWord(e.name).test(text)) return e
    const first = e.firstName?.toLowerCase()
    if (first && first.length > 1 && !own.has(first) && !COMMON_WORD_NAMES.has(first) && wholeWord(e.firstName).test(text)) return e
  }
  return null
}
