// Ready-made answers for the five demo transcripts: what Claude would write.
// Each "why" is copied word for word from its transcript, as the app checks.
// The stand-in for Claude picks one by a phrase in the transcript, and the
// stage by the CRM's stage ids in the prompt.

const STAGES = {
  decided: { hubspot: 'decisionmakerboughtin', salesforce: 'Id. Decision Makers' },
  qualified: { hubspot: 'qualifiedtobuy', salesforce: 'Qualification' },
}

export const CANNED = [
  {
    match: 'Finance approved the budget on Monday',
    answer: (crm) => ({
      summary:
        'Dana confirmed that finance approved the budget: $30,000 for the first year, for sixty seats instead of fifty. Acme wants to sign by January 15, before their busy season. Their CFO, Priya Shah, signs the contract and has said yes in principle. Legal still has to review the data processing terms.',
      next_steps: ['Sam sends the order form and the DPA by Friday.', 'Sam books a short call with Priya Shah next week.', 'Sam adds Priya Shah to the email thread.'],
      risks: ['Legal review of the data processing terms may be slow over the holidays.'],
      changes: {
        stage: { value: STAGES.decided[crm], why: "I'd call this decided on our side" },
        amount: { value: 30000, why: 'We can do $30,000 for the first year, which covers sixty seats, not fifty.' },
        close_date: { value: '2027-01-15', why: 'we need to sign by January 15' },
        next_step: { value: 'Send the order form and DPA by Friday', why: "I'll send the order form and DPA by Friday" },
      },
      contacts: [{ email: 'priya.shah@acmelogistics.com', first_name: 'Priya', last_name: 'Shah', why: 'Her email is priya.shah@acmelogistics.com' }],
    }),
  },
  {
    match: 'security review usually takes us six weeks',
    answer: () => ({
      summary:
        "Sam showed the routing rules and the audit log, which answers the compliance team's question. Brightwave's security team needs the SOC 2 report and a security questionnaire first, and their review takes about six weeks, so the close moves to March 31. The budget stays the same.",
      next_steps: ['Sam sends the SOC 2 Type II report today.', 'Sam sends the completed security questionnaire by next Wednesday.'],
      risks: ['Brightwave is also looking at one other vendor.', 'The six-week security review pushes the close into March.'],
      changes: {
        stage: null,
        amount: null,
        close_date: { value: '2027-03-31', why: "Let's plan to close by March 31." },
        next_step: { value: 'Send the SOC 2 report and the security questionnaire', why: 'Next step on my side is to send the SOC 2 report and the security questionnaire.' },
      },
      contacts: [{ email: 'ines.duarte@brightwave.health', first_name: 'Ines', last_name: 'Duarte', why: 'our security team will need your SOC 2 report and a completed security questionnaire' }],
    }),
  },
  {
    match: 'design studio with about twelve people',
    answer: (crm) => ({
      summary:
        'Maya runs operations at Cedar & Pine, a design studio of about twelve people. Their client requests are spread over email and chat. The starter plan for twelve people is $9,600 a year, which is within their budget, and Maya can decide alone. They will sign at the end of a two-week trial if it goes well.',
      next_steps: ['Sam sets up a two-week trial for the team today.'],
      risks: [],
      changes: {
        stage: { value: STAGES.qualified[crm], why: 'I can decide on this myself.' },
        amount: { value: 9600, why: 'For twelve people it would be $9,600 a year.' },
        close_date: null,
        next_step: { value: 'Set up a two-week trial', why: "I'll set up a two-week trial for your team today." },
      },
      contacts: [{ email: 'maya@cedarpine.co', first_name: 'Maya', last_name: 'Lindqvist', why: 'maya@cedarpine.co works.' }],
    }),
  },
  {
    match: 'roll it out to the Oslo office',
    answer: () => ({
      summary:
        'The pilot went well, and Fjord Freight wants Relaybase for the Oslo office too. The contract is with procurement, and Lars wants to sign by January 15. A competitor offered a lower price, which procurement will ask about.',
      next_steps: ["Sam sends a short comparison before Thursday's procurement meeting."],
      risks: ['A competitor offered a lower price last week.'],
      changes: {
        stage: null,
        amount: null,
        close_date: { value: '2027-01-15', why: "We'd like to sign by January 15" },
        next_step: { value: "Send the price comparison before Thursday's procurement meeting", why: 'Please send that comparison before our procurement meeting on Thursday.' },
      },
      contacts: [],
    }),
  },
  {
    match: 'building developer tools',
    answer: () => ({
      summary: 'An informal first chat with Ollie from Juniper Labs, a team of about eight building developer tools. They have no real need yet and want to talk again in the spring.',
      next_steps: ['Sam gets back in touch with Ollie in the spring.'],
      risks: ['There is no budget or need yet.'],
      changes: { stage: null, amount: null, close_date: null, next_step: null },
      contacts: [],
    }),
  },
]

const GENERIC = () => ({
  summary: 'The call was summarized from the transcript. No CRM change was clear enough to propose.',
  next_steps: [],
  risks: [],
  changes: { stage: null, amount: null, close_date: null, next_step: null },
  contacts: [],
})

// The answer for one prompt: by a phrase of the transcript, and the CRM by its stage ids.
export function cannedAnswer(prompt) {
  const crm = /Stage ids:[^\n]*Id\. Decision Makers/.test(prompt) ? 'salesforce' : 'hubspot'
  const noDeal = prompt.includes('No deal is given.')
  const found = CANNED.find((c) => prompt.includes(c.match))
  const answer = found ? found.answer(crm) : GENERIC()
  // Without a deal, Claude is told to propose no change.
  return noDeal ? { ...answer, changes: { stage: null, amount: null, close_date: null, next_step: null }, contacts: [] } : answer
}
