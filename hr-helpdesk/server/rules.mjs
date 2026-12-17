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
export const PAY_WORDS = [
  'pay', 'pays', 'paid', 'underpaid', 'overpaid', 'paycheck', 'paychecks', 'paycheque', 'paycheques', 'payroll', 'overtime',
  'payslip', 'payslips', 'salary', 'salaries', 'wage', 'wages', 'deduction', 'deductions', 'deducted', 'tax', 'taxes', 'taxed', 'bonus', 'bonuses',
]
const PAY = new RegExp(`\\b(?:${PAY_WORDS.join('|')})\\b`, 'i')
const WHEN = /\b(?:when|what day|which day|dates?|payday|paydays|schedule|calendar)\b/i
const AMOUNT = /\b(?:how much|amount|short|shortfall|missing|wrong|less|more|error|mistake|incorrect|owed|owe|underpaid|overpaid|deducted|deduction|deductions|rate|raise|increase|bonus|bonuses|tax|taxes|taxed|overtime)\b|[$£€]\s?\d/i

export function isPayQuestion(question) {
  const text = String(question || '')
  if (!PAY.test(text)) return false
  return !(WHEN.test(text) && !AMOUNT.test(text))
}

// 2. Other people's details. The server already reads only the asker's own
// records (the AI's tools take no employee id), so this rule only gives a
// clear answer when a question names a colleague. It matches a colleague's
// full name, or their first name as a whole word, and skips the asker.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wholeWord = (word) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu')

export function namedColleague(question, employees, askerId) {
  const text = String(question || '')
  if (!Array.isArray(employees)) return null
  const asker = employees.find((e) => e.id === askerId)
  const own = new Set([asker?.firstName, asker?.name].filter(Boolean).map((s) => s.toLowerCase()))
  for (const e of employees) {
    if (e.id === askerId) continue
    if (e.name && !own.has(e.name.toLowerCase()) && wholeWord(e.name).test(text)) return e
    if (e.firstName && e.firstName.length > 1 && !own.has(e.firstName.toLowerCase()) && wholeWord(e.firstName).test(text)) return e
  }
  return null
}
