// The AI that answers a question, with Claude through the Messages API and
// three tools. The tools take no employee id: the server runs them for the
// asker it already chose, so no question can reach someone else's records.
import Anthropic from '@anthropic-ai/sdk'
import { AppError, SAY } from './errors.mjs'

export const MODEL = 'claude-opus-5-5'
export const MAX_TURNS = 5
export const HR_REASONS = { pay: 'About pay', no_policy: 'No policy covers it', asked_for_hr: 'Asked for HR' }

export const TOOLS = [
  {
    name: 'my_time_off',
    description: 'The asker\'s own time-off balances from the HR system (each type, the days left, the days used this year). Takes no input: it only ever reads the asker\'s records.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'search_handbook',
    description: 'Search the company handbook (the policy docs) for a topic. Answers the best matching passages, each with its doc title. Answers an empty list when no policy covers it.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to look for, in a few words, such as "parental leave" or "expenses taxi".' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'hand_to_hr',
    description:
      'Send the question to the HR team\'s inbox. Use it for any question about an amount of pay (reason "pay"), when the handbook has no policy on the question (reason "no_policy"), or when the asker wants a person (reason "asked_for_hr").',
    input_schema: {
      type: 'object',
      properties: {
        reason: { type: 'string', enum: Object.keys(HR_REASONS) },
        summary: { type: 'string', description: 'One sentence for HR saying what the asker needs.' },
      },
      required: ['reason', 'summary'],
      additionalProperties: false,
    },
  },
]

export function systemPrompt(employee, today) {
  return [
    `You are the HR helpdesk for a company's staff. You are answering ${employee.name} (${employee.jobTitle || 'staff'}). Today is ${today}.`,
    'Answer only from what your tools return: my_time_off for leave balances, search_handbook for policies. Never guess a number or a rule.',
    'When you answer from the handbook, keep to what the passage says, in two or three short sentences.',
    'If search_handbook finds no passage that covers the question, call hand_to_hr with reason "no_policy".',
    'Call hand_to_hr with reason "pay" for any question about an amount of pay: a salary, a payslip, a paycheck, overtime, a bonus, tax or a deduction. Never discuss the amount yourself. Questions only about pay dates, whether a kind of leave is paid, or what the company pays for (travel, equipment) are answered from the handbook.',
    'If the asker wants a person, call hand_to_hr with reason "asked_for_hr".',
    'You only know the asker\'s own records. Never answer about another employee.',
    'Write plain sentences, no headings or lists, at most 80 words.',
  ].join('\n')
}

// Claude's errors as one plain sentence each.
export function aiError(error) {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AppError(502, SAY.aiKey, 'ai_key', error.message)
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError || error?.status === 529) {
    return new AppError(503, SAY.aiBusy, 'ai_busy', error.message)
  }
  if (error instanceof Anthropic.AnthropicError) return new AppError(502, SAY.aiFailed, 'ai_failed', error.message)
  return null
}

// `client` is an Anthropic client. `tools` runs each tool for the asker:
// { myTimeOff(), searchHandbook(query), handToHr(reason, summary) }.
export function createAssistant({ client, model = MODEL, maxTokens = 2000 }) {
  return {
    async answer({ question, employee, today, tools }) {
      const messages = [{ role: 'user', content: question }]
      let source = null
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        let response
        try {
          response = await client.messages.create({
            model,
            max_tokens: maxTokens,
            thinking: { type: 'adaptive' },
            output_config: { effort: 'low' },
            system: systemPrompt(employee, today),
            tools: TOOLS,
            messages,
          })
        } catch (error) {
          throw aiError(error) || error
        }
        // A refusal ends the answer: no tool runs after it.
        if (response.stop_reason === 'refusal') return { answer: SAY.aiFailed, source: null, sentToHr: false }
        const uses = response.content.filter((b) => b.type === 'tool_use')
        if (response.stop_reason !== 'tool_use' || !uses.length) {
          const text = response.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n')
            .trim()
          return { answer: text || SAY.aiFailed, source, sentToHr: false }
        }
        messages.push({ role: 'assistant', content: response.content })
        const results = []
        for (const use of uses) {
          if (use.name === 'hand_to_hr') {
            const reason = HR_REASONS[use.input?.reason] ? use.input.reason : 'asked_for_hr'
            await tools.handToHr(HR_REASONS[reason], String(use.input?.summary || ''))
            return { answer: reason === 'pay' ? SAY.pay : reason === 'no_policy' ? SAY.noPolicy : SAY.askedForHr, source: null, sentToHr: true }
          }
          let content
          if (use.name === 'my_time_off') {
            content = JSON.stringify(await tools.myTimeOff())
          } else if (use.name === 'search_handbook') {
            const hits = await tools.searchHandbook(String(use.input?.query || question))
            if (hits.length) source = { title: hits[0].title, url: hits[0].url }
            content = JSON.stringify(hits.map(({ title, excerpt }) => ({ title, excerpt })))
          } else {
            results.push({ type: 'tool_result', tool_use_id: use.id, content: `No tool named ${use.name}.`, is_error: true })
            continue
          }
          results.push({ type: 'tool_result', tool_use_id: use.id, content })
        }
        messages.push({ role: 'user', content: results })
      }
      return { answer: SAY.aiFailed, source: null, sentToHr: false }
    },
  }
}
