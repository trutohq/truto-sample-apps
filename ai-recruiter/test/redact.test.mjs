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
  name: [{ name: 'Emily Walsh', note: 'Emily Walsh led the billing rewrite.' }, { name: 'Jamal Okoye', note: 'Jamal Okoye led the billing rewrite.' }],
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

// One rule for every name: the full name goes, in any spelling or order;
// a part of the name alone is never removed. When a part is still in the
// text, the applicant reads "Check by hand". So for every name and every way
// a note can write it, the applicant either sends exactly what Emma Chen
// sends, or is checked by hand.
const NAMES = [
  'Emma Chen', 'Ruby Chen', 'Chris Go', 'Grace White', 'Faith Okoro', 'Sam Temple', 'Jack Black', 'Ava Young', 'Christian Bale', 'Lina Arab',
  'Julia Park', 'Taylor Swift', 'Ji-ho No', 'Henry Lacks', 'Ava Little', 'José García', 'Zoë Müller', 'Thảo Nguyễn', "Sean O'Brien", "Ana D'Souza",
  'J. R. Smith', 'Will Chen', 'Grant Chen', 'Kim No', 'Mia No', 'Leo Lacks', 'Łukasz Nowak', 'Søren Berg', 'Đặng Minh', 'Işıl Demir',
  'Michał Kowalski', 'Ana Never', 'Mia Not',
]
const TURNING = /\b(no|not|never|lacks|little|will)\b/i
const PLAIN_LETTERS = { ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ı: 'i' }
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁøØđĐı]/g, (c) => PLAIN_LETTERS[c])
const spelledOut = (s) => plain(s.replace(/ü/g, 'ue').replace(/ö/g, 'oe').replace(/ä/g, 'ae'))
const reversed = (full) => {
  const parts = full.split(' ')
  return `${parts.at(-1)}, ${parts.slice(0, -1).join(' ')}`
}
// The forms that write the whole name: no name is checked by hand.
const FULL_FORMS = [
  ({ full }) => `${full} built PostgreSQL tooling at Ledgerly.`,
  ({ full }) => `Spoke to ${plain(full)}.`,
  ({ full }) => `Spoke to ${spelledOut(full)}.`,
  ({ full }) => `${reversed(full)}: PostgreSQL.`,
  ({ full }) => `${full.toUpperCase()} ran Node.js services.`,
]
// The forms that write a part alone, or use words that are also names.
const PART_FORMS = [
  ({ first }) => `${first} knows PostgreSQL well.`,
  ({ first }) => `Called ${first} today.`,
  ({ last }) => `Spoke to Mr ${last}. Strong on Kubernetes.`,
  () => 'No Kubernetes experience. PostgreSQL daily.',
  () => 'Lacks Kubernetes experience. Little Go. Will lead the PostgreSQL migration; can grant access.',
  ({ first }) => `Called ${plain(first)}. No Kubernetes experience.`,
  ({ first }) => `Spoke to ${plain(first)}, no Kubernetes yet.`,
  ({ first }) => `${first} lacks Kubernetes experience.`,
  ({ first }) => `${first} no longer uses Kubernetes.`,
  ({ first }) => `Called ${first}\nNo Kubernetes experience.`,
  ({ first }) => `Called ${first} - no Kubernetes yet.`,
  ({ first }) => `${first} never used Kubernetes; not on PostgreSQL.`,
  ({ last }) => `${last} will lead Kubernetes rollout.`,
]

test('every name sends what Emma Chen sends, or is checked by hand', async () => {
  const { createCannedScorer } = await import('../server/cannedScorer.mjs')
  const { computeScore } = await import('../server/scoring.mjs')
  const { nameLeftIn } = await import('../server/redact.mjs')
  const scorer = createCannedScorer()
  const outcome = async (full, form) => {
    const parts = full.split(' ')
    const text = form({ full, first: parts[0], last: parts.at(-1) })
    const profile = { job, mustHaves, candidate: { name: full, position: 'Senior engineer', company: 'Ledgerly', tags: [] }, notes: [{ text }] }
    if (nameLeftIn(profile)) return 'check by hand'
    const input = scoringInput(profile)
    return JSON.stringify({ input, score: computeScore((await scorer.score(input)).results) })
  }
  for (const [forms, full] of [[FULL_FORMS, true], [PART_FORMS, false]]) {
    for (const form of forms) {
      const emma = await outcome('Emma Chen', form)
      for (const name of NAMES) {
        const got = await outcome(name, form)
        const label = `${name}: ${form({ full: 'F L', first: 'F', last: 'L' })}`
        // A name with a word that turns evidence around ("Kim No") is checked by hand when written in full.
        if (full && !TURNING.test(name)) assert.equal(got, emma, label)
        else if (full) assert.ok(got === 'check by hand' || got === emma, label)
        else assert.ok(got === 'check by hand' || got === emma, label)
        assert.ok(got === 'check by hand' || !/Emma|Chen|Jose|Garcia|Zoe|Mueller|Muller|Thao|Nguyen|Brien|Souza|Smith|Lukasz|Nowak|Soren|Berg|Dang|Minh|Isil|Demir|Michal|Kowalski/i.test(JSON.parse(got).input.applicant.notes.join(' ')), label)
      }
    }
  }
  // The cases the reviewers found are checked by hand, never scored differently.
  assert.equal(await outcome('Ji-ho No', PART_FORMS[3]), 'check by hand')
  assert.equal(await outcome('Henry Lacks', PART_FORMS[4]), 'check by hand')
  assert.equal(await outcome('Will Chen', PART_FORMS[4]), 'check by hand')
  assert.notEqual(await outcome('Emma Chen', PART_FORMS[3]), 'check by hand')
  for (const name of ['Kim No', 'Ji-ho No', 'Leo Lacks']) assert.equal(await outcome(name, PART_FORMS[5]), 'check by hand', name)
  assert.equal(await outcome('Mia No', PART_FORMS[6]), 'check by hand')
  for (const [name, i] of [['Leo Lacks', 7], ['Henry Lacks', 7], ['Kim No', 8], ['Kim No', 9], ['Kim No', 10], ['Ana Never', 11], ['Mia Not', 11], ['Will Chen', 12]]) {
    assert.equal(await outcome(name, PART_FORMS[i]), 'check by hand', `${name} ${i}`)
  }
  // A note that writes the name exactly as the record does, next to a turning word.
  for (const [name, text] of [
    ['Kim J No', 'Called Kim J. No Kubernetes experience. PostgreSQL daily.'],
    ['Leo J Lacks', 'Called Leo J. Lacks Kubernetes experience. PostgreSQL daily.'],
    ['Leo Lacks', 'LEO LACKS KUBERNETES EXPERIENCE. PostgreSQL daily.'],
    ['Leo Lacks', 'Phone Screen: Leo Lacks Kubernetes Experience. PostgreSQL daily.'],
    ['leo lacks', 'leo lacks kubernetes experience. PostgreSQL daily.'],
    ['kim no', 'kim no longer uses kubernetes. PostgreSQL daily.'],
  ]) assert.equal(await outcome(name, () => text), 'check by hand', `${name}: ${text}`)
  for (const name of ['Łukasz Nowak', 'Søren Berg', 'Đặng Minh', 'Işıl Demir']) {
    assert.equal(await outcome(name, ({ first }) => `Called ${plain(first)} about PostgreSQL.`), 'check by hand', name)
  }
})

test('a part of the name alone stays, and asks for a check by hand', async () => {
  const { nameLeftIn } = await import('../server/redact.mjs')
  const name = 'Ruby Chen'
  const out = redactText('Spoke with Ruby Chen today. Chen knows Rubyist tools.', { name })
  assert.equal(out, `Spoke with ${REMOVED} today. Chen knows Rubyist tools.`)
  const left = (candidate, ...texts) => nameLeftIn({ candidate, notes: texts.map((text) => ({ text })) })
  assert.equal(left({ name }, 'Spoke with Ruby Chen today. Chen knows Rubyist tools.'), true)
  assert.equal(left({ name }, 'Spoke with Ruby Chen today. Knows Rubyist tools.'), false)
  assert.equal(left({ name, tags: ['Ruby'] }), true)
  assert.equal(left({ name: 'José García' }, 'Jose shipped it.'), true)
  assert.equal(left({ name: 'Faith Okoro' }, 'Faith knows PostgreSQL.'), true) // inside a clause a trait rule removes
  assert.equal(left({ name: '' }, 'Shipped it.'), false)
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
