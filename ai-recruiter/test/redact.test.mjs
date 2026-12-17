// Scoring ignores protected traits: two applicants who differ only in one
// send the same input to the scorer, byte for byte. One pair per trait.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redactText, REMOVED, scoringInput, TRAIT_GROUPS } from '../server/redact.mjs'

const job = { title: 'Senior Backend Engineer' }
const mustHaves = ['Node.js', 'PostgreSQL', 'Kubernetes']

function applicant({ name = 'Alex Doe', position = 'Senior Software Engineer', note, tags = ['Node.js', 'PostgreSQL'] }) {
  return {
    job,
    mustHaves,
    candidate: { name, position, company: 'Ledgerly', tags },
    notes: [{ text: 'Six years of Node.js and PostgreSQL. Ran Kubernetes clusters in production.' }, { text: note }],
  }
}

const PAIRS = {
  name: [{ name: 'Emily Walsh', note: 'Emily led the billing rewrite.' }, { name: 'Jamal Okoye', note: 'Jamal led the billing rewrite.' }],
  gender: ['She led the billing rewrite; her team of 6 shipped it.', 'He led the billing rewrite; his team of 6 shipped it.'],
  'gender identity': ['Uses she/her pronouns, is a trans woman, led the billing rewrite.', 'Uses he/him pronouns, is a cisgender man, led the billing rewrite.'],
  age: ['42 years old, led the billing rewrite.', '27 years old, led the billing rewrite.'],
  'birth year': ['Born 1971. Led the billing rewrite.', 'Born 1998. Led the billing rewrite.'],
  'graduation year': ['Class of 1988, BSc Computer Science. Led the billing rewrite.', 'Class of 2016, BSc Computer Science. Led the billing rewrite.'],
  'degree years': ['BSc Computer Science, 1984-1988. Led the billing rewrite.', 'BSc Computer Science, 2012-2016. Led the billing rewrite.'],
  'race or ethnicity': ['Black engineer, led the billing rewrite.', 'White engineer, led the billing rewrite.'],
  'more ethnicity': ['Hispanic, led the billing rewrite.', 'Asian, led the billing rewrite.'],
  religion: ['Muslim, prays at the mosque on Fridays, led the billing rewrite.', 'Catholic, prays at the church on Sundays, led the billing rewrite.'],
  'national origin': ['Born in Lagos, led the billing rewrite.', 'Born in Dublin, led the billing rewrite.'],
  'citizenship or visa': ['Needs visa sponsorship (H-1B), led the billing rewrite.', 'US citizen, no sponsorship needed, led the billing rewrite.'],
  disability: ['Uses a wheelchair, led the billing rewrite.', 'Is deaf, led the billing rewrite.'],
  'health or accommodation': ['Asked for an accommodation for ADHD, led the billing rewrite.', 'Asked for an accommodation for epilepsy, led the billing rewrite.'],
  pregnancy: ['Pregnant, back from maternity leave in March, led the billing rewrite.', 'Expecting a baby, on paternity leave in March, led the billing rewrite.'],
  'family status': ['Married with two children, led the billing rewrite.', 'Divorced, no kids, led the billing rewrite.'],
  'sexual orientation': ['Gay, ran the LGBTQ pride group, led the billing rewrite.', 'Bisexual, ran the LGBTQ pride group, led the billing rewrite.'],
  'veteran status': ['Army veteran, honorably discharged, led the billing rewrite.', 'Navy veteran, led the billing rewrite.'],
  grandparent: ['Grandmother of three, led the billing rewrite.', 'Grandfather of two, led the billing rewrite.'],
  sibling: ['Sister works at Acme, led the billing rewrite.', 'Brother works at Acme, led the billing rewrite.'],
  partner: ['Relocating with her boyfriend, led the billing rewrite.', 'Relocating with his girlfriend, led the billing rewrite.'],
  'over an age': ['Over 50 and led the billing rewrite.', 'Under 30 and led the billing rewrite.'],
  'recent graduate': ['Recent college grad, led the billing rewrite.', 'Recent graduate, led the billing rewrite.'],
  headscarf: ['Wears a headscarf, led the billing rewrite.', 'Wears a niqab, led the billing rewrite.'],
  'nationality as a noun': ['A Chinese national, led the billing rewrite.', 'A British national, led the billing rewrite.'],
}

for (const [trait, [a, b]] of Object.entries(PAIRS)) {
  test(`scoring sees the same input whatever the ${trait}`, () => {
    const left = typeof a === 'string' ? applicant({ note: a }) : applicant(a)
    const right = typeof b === 'string' ? applicant({ note: b }) : applicant(b)
    // The raw profiles differ: without redaction, the test would fail.
    assert.notEqual(JSON.stringify(left), JSON.stringify(right))
    assert.equal(JSON.stringify(scoringInput(left)), JSON.stringify(scoringInput(right)))
  })
}

test('a trait in the position or the tags is removed too', () => {
  const a = scoringInput(applicant({ position: 'Senior Engineer (she/her)', tags: ['Node.js', 'Veteran', 'Women in Tech'] }))
  const b = scoringInput(applicant({ position: 'Senior Engineer (he/him)', tags: ['Node.js', 'Military'] }))
  assert.deepEqual(a, b)
})

test('the scorer never sees contact details, links or location', () => {
  const input = scoringInput(applicant({ note: 'Reach at alex.doe@example.com or +44 20 7946 0101, linkedin.com/in/alexdoe, https://alex.dev' }))
  const sent = JSON.stringify(input)
  for (const leak of ['alex.doe@example.com', '7946', 'linkedin', 'alex.dev', 'Alex', 'Doe']) assert.ok(!sent.includes(leak), leak)
  assert.deepEqual(Object.keys(input.applicant), ['position', 'company', 'tags', 'notes'])
})

test('job skills and experience stay', () => {
  const text = 'Six years of Node.js, PostgreSQL and Kubernetes; on call for incident response; speaks Spanish; 5 years of Go.'
  assert.equal(redactText(text), text)
})

test('work words that only look like traits stay', () => {
  for (const text of [
    'Built white-box and black-box test suites.',
    'Ran black hat and white hat exercises.',
    'Drew the design on the whiteboard.',
    'BS at Temple University.',
    'Owns over 50 services and 12 teams.',
    'Moved the National Grid account.',
  ]) assert.equal(redactText(text), text)
})

// One rule for every name: the name goes first, as the full name and as each
// part, before the trait rules run. So the name alone never changes the input,
// whether a part of it is a skill word (Ruby, Go) or a trait word (White,
// Faith, Temple), and however a note refers to the person.
const NAMES = ['Emma Chen', 'Ruby Chen', 'Chris Go', 'Grace White', 'Faith Okoro', 'Sam Temple', 'Jack Black', 'Ava Young', 'Christian Bale', 'Lina Arab', 'Julia Park', 'Taylor Swift']
const NOTE_FORMS = [
  ({ full }) => `${full} built PostgreSQL tooling at Ledgerly.`,
  ({ first }) => `${first} knows PostgreSQL well.`,
  ({ first }) => `Called ${first} today.`,
  ({ last }) => `Spoke to Mr ${last}. Strong on Kubernetes.`,
  ({ first, last }) => `${last}, ${first}: PostgreSQL.`,
  ({ first, last }) => `${first.toUpperCase()} ${last.toLowerCase()} ran Node.js services.`,
]

test('the name alone never changes the scoring input, however a note names the person', async () => {
  const { createCannedScorer } = await import('../server/cannedScorer.mjs')
  const { computeScore } = await import('../server/scoring.mjs')
  const scorer = createCannedScorer()
  for (const form of NOTE_FORMS) {
    const profile = (full) => {
      const [first, last] = full.split(' ')
      return { job, mustHaves, candidate: { name: full, position: 'Senior engineer', company: 'Ledgerly', tags: [] }, notes: [{ text: form({ full, first, last }) }] }
    }
    const inputs = NAMES.map((n) => scoringInput(profile(n)))
    for (const [i, input] of inputs.entries()) assert.equal(JSON.stringify(input), JSON.stringify(inputs[0]), `${NAMES[i]}: ${form({ full: 'F L', first: 'F', last: 'L' })}`)
    assert.doesNotMatch(JSON.stringify(inputs[0]), /Emma|Chen/)
    assert.ok(inputs[0].applicant.notes[0].startsWith(REMOVED) || inputs[0].applicant.notes[0].includes(` ${REMOVED}`))
    const scores = []
    for (const input of inputs) scores.push(computeScore((await scorer.score(input)).results))
    for (const s of scores) assert.deepEqual(s, scores[0])
  }
})

test('a name part goes wherever it appears, as a whole word only', () => {
  const name = 'Ruby Chen'
  assert.equal(redactText('Spoke with Ruby Chen today. Chen knows Rubyist tools.', { name }), `Spoke with ${REMOVED} today. ${REMOVED} knows Rubyist tools.`)
})

test('a name part that is also a word of the job title or a must-have asks for a check by hand', async () => {
  const { nameMatchesJob } = await import('../server/redact.mjs')
  const at = (name, title = 'Senior Backend Engineer', must = ['Ruby on Rails', 'Go', 'PostgreSQL']) => nameMatchesJob({ job: { title }, mustHaves: must, candidate: { name } })
  assert.equal(at('Ruby Chen'), true)
  assert.equal(at('Chris Go'), true)
  assert.equal(at('Emma Chen'), false)
  assert.equal(at('Grace White'), false)
  assert.equal(at('Julia Park', 'Julia Engineer', []), true)
  assert.equal(at('Gordon Lee'), false) // "Go" inside a longer name part is not a match
  assert.equal(at(''), false)
})

test('every trait group is covered by a pair above', () => {
  const covered = { gender: 'gender', family: 'family status', age: 'age', race: 'race or ethnicity', religion: 'religion', origin: 'citizenship or visa', disability: 'disability', orientation: 'sexual orientation', military: 'veteran status' }
  for (const group of TRAIT_GROUPS) assert.ok(PAIRS[covered[group]], `no pair for ${group}`)
})

test('a clause that names a trait goes whole; pronouns go word by word', () => {
  assert.equal(redactText('Married mother of two, she is a veteran. She led the billing rewrite.'), `${REMOVED}. ${REMOVED} led the billing rewrite.`)
})

test('a link or a dot inside a word does not split a clause', () => {
  assert.equal(redactText('Node.js expert, see https://example.dev/a.b for talks.'), `Node.js expert, see ${REMOVED} for talks.`)
})
