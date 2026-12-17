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
// Decision: "paid" in a kind of leave ("paid time off", "is parental leave
// paid?") and "pay for" / "pays for" (who covers a cost: "does the company pay
// for a taxi?") are policy questions, not pay. Unless the question also names
// an amount, a mistake or a shortfall, they go on to the handbook.
export const PAY_WORDS = [
  'pay', 'pays', 'paid', 'underpaid', 'overpaid', 'paycheck', 'paychecks', 'paycheque', 'paycheques', 'payroll', 'overtime', 'payday', 'paydays',
  'payslip', 'payslips', 'salary', 'salaries', 'wage', 'wages', 'deduction', 'deductions', 'deducted', 'tax', 'taxes', 'taxed', 'bonus', 'bonuses',
]
const PAY = new RegExp(`\\b(?:${PAY_WORDS.join('|')})\\b`, 'i')
const WHEN = /\b(?:when|what day|which day|dates?|payday|paydays|schedule|calendar)\b/i
const AMOUNT = /\b(?:how much|amount|short|shortfall|missing|wrong|less|more|error|mistake|incorrect|owed|owe|underpaid|overpaid|deducted|deduction|deductions|rate|raise|increase|bonus|bonuses|tax|taxes|taxed|overtime)\b|[$£€]\s?\d/i
const LEAVE = String.raw`(?:leave|time off|holidays?|vacation|days? off|pto|sick days?)`
const POLICY_USES = [
  new RegExp(String.raw`\bpaid\s+(?:\w+\s+){0,2}?${LEAVE}\b`, 'gi'), // paid leave, paid parental leave, paid time off
  new RegExp(String.raw`\b${LEAVE}\s+(?:\w+\s+){0,2}?paid\b`, 'gi'), // is parental leave paid, is sick leave fully paid
  /\bpays?\s+for\b/gi, // who covers a cost
]

export function isPayQuestion(question) {
  const text = String(question || '')
  if (!PAY.test(text)) return false
  if (AMOUNT.test(text)) return true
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
