// What scoring sees about an applicant, and nothing else. Protected traits
// are taken out here, before the model is called, so two applicants who
// differ only in them send the same bytes (test/redact.test.mjs checks it).
//
// Left out whole: name, email addresses, phone numbers, social links, photo,
// location, source and school (a school's name can stand for religion,
// gender or race). Sent: the job title, the must-haves, the current
// position, company, tags and the notes in Ashby, each through redactText.
//
// redactText removes, as "[removed]", word by word: the applicant's own
// name, emails, phone numbers, web links, years, pronouns and honorifics.
// It removes the whole clause (up to a comma, full stop, bracket or the
// like) that mentions any of these:
// - gender: gendered words, gender identity;
// - age: "34 years old", "aged 52", "born 1980", any year from 1940 to 2039
//   (birth, graduation and "class of" years), generation words;
// - marital and family status, pregnancy and parental leave;
// - race, colour and ethnicity; religion; national origin and citizenship
//   (visa, sponsorship, citizenship, "born in …");
// - disability and health; sexual orientation; veteran and military status.
// Nationality adjectives ("Spanish") stay, since they also name languages a
// job may ask for, but "a Chinese national" goes; the scoring instruction
// tells Claude to ignore any trait that gets through. Work words that only
// look like traits stay: white-box, black-hat, Temple University.
export const REMOVED = '[removed]'

const words = (list) => list.map((w) => w.trim()).filter(Boolean)

// Each entry is a word or phrase; spaces match any spacing or a hyphen.
const TRAIT_PHRASES = {
  gender: words([
    'man', 'woman', 'men', 'women', 'male', 'female', 'boy', 'girl', 'boys', 'girls', 'gentleman', 'gentlemen', 'lady', 'ladies',
    'guy', 'gal', 'transgender', 'trans', 'nonbinary', 'non binary', 'cisgender', 'gender', 'pronouns', 'she her', 'he him', 'they them',
    'boyfriend', 'girlfriend', 'sister', 'sisters', 'brother', 'brothers', 'niece', 'nephew', 'aunt', 'uncle',
  ]),
  family: words([
    'married', 'divorced', 'widowed', 'widow', 'widower', 'spouse', 'wife', 'husband', 'fiance', 'fiancee',
    'mother', 'father', 'mom', 'mum', 'dad', 'parents', 'son', 'daughter', 'sons', 'daughters', 'child', 'children', 'kids',
    'grandmother', 'grandfather', 'grandparent', 'grandparents', 'grandma', 'grandpa', 'grandchild', 'grandchildren', 'grandkids',
    'grandson', 'granddaughter', 'sibling', 'siblings',
    'pregnant', 'pregnancy', 'expecting a baby', 'maternity', 'paternity', 'parental leave', 'maternity leave', 'paternity leave',
    'childcare', 'family status', 'marital status',
  ]),
  age: words([
    'young', 'younger', 'youthful', 'elderly', 'older worker', 'retired', 'retiree', 'retirement', 'millennial', 'millennials',
    'boomer', 'boomers', 'gen z', 'gen x', 'generation z', 'digital native', 'date of birth', 'birthday', 'dob',
  ]),
  race: words([
    'asian', 'hispanic', 'latino', 'latina', 'latinx', 'latine', 'african american', 'caucasian',
    'native american', 'indigenous', 'aboriginal', 'pacific islander', 'alaska native', 'arab', 'middle eastern', 'biracial',
    'mixed race', 'person of color', 'people of color', 'poc', 'bipoc', 'ethnicity', 'ethnic', 'racial', 'skin colour', 'skin color',
  ]),
  religion: words([
    'religion', 'religious', 'faith', 'christian', 'catholic', 'protestant', 'evangelical', 'mormon', 'muslim', 'islam', 'islamic',
    'jewish', 'judaism', 'jew', 'hindu', 'hinduism', 'buddhist', 'buddhism', 'sikh', 'atheist', 'agnostic', 'church', 'mosque',
    'synagogue', 'hijab', 'headscarf', 'head scarf', 'niqab', 'burqa', 'kippah', 'yarmulke', 'turban', 'sabbath', 'ramadan', 'halal', 'kosher', 'prayer', 'pray',
  ]),
  origin: words([
    'citizen', 'citizens', 'citizenship', 'nationality', 'national origin', 'visa', 'visas', 'sponsorship', 'sponsor', 'sponsored',
    'h1b', 'h 1b', 'green card', 'work permit', 'work authorization', 'immigrant', 'immigrants', 'immigration', 'refugee',
    'asylum', 'naturalized', 'native speaker', 'non native', 'accent', 'foreigner', 'foreign born', 'expat',
  ]),
  disability: words([
    'disability', 'disabilities', 'disabled', 'handicap', 'handicapped', 'wheelchair', 'blind', 'deaf', 'hard of hearing',
    'autism', 'autistic', 'adhd', 'dyslexia', 'dyslexic', 'neurodivergent', 'neurodiverse', 'accommodation', 'accommodations',
    'chronic illness', 'illness', 'cancer', 'diabetes', 'diabetic', 'epilepsy', 'mental health', 'depression', 'anxiety', 'ptsd',
    'medical leave', 'sick leave', 'impairment', 'impaired', 'health condition', 'medical condition',
  ]),
  orientation: words([
    'gay', 'lesbian', 'bisexual', 'queer', 'lgbt', 'lgbtq', 'lgbtqia', 'homosexual', 'heterosexual', 'sexual orientation',
  ]),
  military: words([
    'veteran', 'veterans', 'military', 'army', 'navy', 'air force', 'marines', 'marine corps', 'national guard', 'service member',
    'servicemember', 'armed forces', 'discharged', 'honorably discharged', 'reservist', 'gi bill',
  ]),
}

export const TRAIT_GROUPS = Object.keys(TRAIT_PHRASES)

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const phrase = (p) => p.split(/\s+/).map(escape).join('[\\s-]*')
const ALL_PHRASES = Object.values(TRAIT_PHRASES)
  .flat()
  .sort((a, b) => b.length - a.length)
const TRAITS = new RegExp(`(?<![\\w'])(?:${ALL_PHRASES.map(phrase).join('|')})(?![\\w'])`, 'gi')

// Removed word by word: contact details, years, and the pronouns and
// honorifics, so "She led the rewrite" keeps "led the rewrite".
const WORD_PATTERNS = [
  /[\w.+-]+@[\w-]+(\.[\w-]+)+/g, // emails
  /\b(?:https?:\/\/|www\.)\S+/gi, // links
  /\b[\w-]+\.(?:com|io|net|org|me|dev|co)\/\S*/gi, // bare links (linkedin.com/in/…)
  /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g, // phone numbers
  /'\d{2}\b/g, // '88
  /\b(?:19[4-9]\d|20[0-3]\d)s?\b/g, // any year from 1940 to 2039, and decades (1980s)
]
const PRONOUNS = new RegExp(
  `(?<![\\w'])(?:${['he', 'she', 'him', 'her', 'his', 'hers', 'himself', 'herself', 'mr', 'mrs', 'ms', 'miss', 'mx', 'sir', 'madam', 'ma\'am'].map(escape).join('|')})\\.?(?![\\w'])`,
  'gi',
)

// A clause that matches one of these goes whole: "Uses a wheelchair" and
// "Is deaf" both become "[removed]", so the words around a trait can't tell
// one applicant from another either.
const CLAUSE_PATTERNS = [
  /\b\d{1,3}\s*(?:-\s*)?(?:years?|yrs?|y\/o)[\s-]*old\b/i, // 34 years old, 34-year-old
  /\b\d{1,3}\s*y\/?o\b/i, // 34yo, 34 y/o
  /\b(?:age|aged|ages)\s*:?\s*\d{1,3}\b/i, // age 52, aged: 52
  /\b(?:twenties|thirties|forties|fifties|sixties|seventies)\b/i,
  /\bin\s+(?:my|their|his|her)\s+\d0s\b/i, // in my 50s
  /\bborn\b/i, // born in Lagos, born 1980
  /\b(?:class\s+of|graduated|graduation|grad\s+year|alumn(?:us|a|i|ae))\b/i, // class of '88
  /\brecent\s+(?:college\s+|university\s+|school\s+)?grad(?:uate)?s?\b/i, // recent college grad
  // over 50, under 30, over the age of 40: an age, not "over 50 services".
  /\b(?:over|under)\s+(?:the\s+age\s+of\s+)?[1-9]\d\b(?=\s*(?:$|[,.;:!?)]|and\b|but\b|with\b|so\b))/i,
  /\b(?:over|under)\s+the\s+age\s+of\b/i,
  // Skin colour, but not white-box, black-hat, whiteboard or blacklist.
  /\b(?:black|white)\b(?![\s-]*(?:box|hat|hats|list|listed|lists|listing|board|boards|paper|papers|space|label|belt|friday|swan)\b)/i,
  /\btemple\b(?!\s+university)/i, // a place of worship, not Temple University
  /\b[A-Z][a-z]+(?:ese|ian|an|ish|ch|i)\s+nationals?\b/, // Chinese national, a British national
]

// Clauses end at . ; ! ? , ( ) a line break or a dash between spaces. A dot
// inside a word (Node.js) does not end one.
const CLAUSE_END = /(\.(?=\s|$)|[;!?,()\n/]|\s[-–—]\s)/

// The applicant's own name: the full name, then each part of it, as whole
// words wherever it appears ("Chen, Ruby" and "Mr Go" too). This runs before
// the trait rules, so a name part that is also a trait word (White, Faith,
// Temple) never removes the clause around it.
//
// A name part that is also a word of the job title or a must-have (Ruby, Go,
// Swift) can't be told apart from the skill. Such an applicant is not
// scored at all: see nameMatchesJob.
const wordsOf = (texts) =>
  new Set(
    texts
      .flatMap((t) => String(t || '').toLowerCase().split(/[^\p{L}\p{N}+#]+/u))
      .filter(Boolean),
  )

const nameParts = (name) =>
  String(name || '')
    .split(/[\s,.'’-]+/)
    .filter((p) => p.length >= 2)

function nameRules(name) {
  const parts = nameParts(name)
  if (!parts.length) return []
  return [
    new RegExp(`(?<![\\p{L}\\p{N}])${parts.map(escape).join('[\\s.\'’-]+')}(?![\\p{L}\\p{N}])`, 'giu'),
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu'),
  ]
}

// True when a part of the applicant's name is also a word of the job title
// or the must-haves. The app then asks for a check by hand.
export function nameMatchesJob({ job, mustHaves = [], candidate }) {
  const jobWords = wordsOf([job?.title, ...mustHaves])
  return nameParts(candidate?.name).some((p) => jobWords.has(p.toLowerCase()))
}

const hasTrait = (clause) => {
  TRAITS.lastIndex = 0
  return TRAITS.test(clause) || CLAUSE_PATTERNS.some((p) => p.test(clause))
}

export function redactText(text, { name } = {}) {
  let out = String(text || '')
  // Contact details first, so a link's dots and slashes don't split clauses.
  for (const pattern of WORD_PATTERNS.slice(0, 4)) out = out.replace(pattern, REMOVED)
  for (const rule of nameRules(name)) out = out.replace(rule, REMOVED)
  out = out
    .split(CLAUSE_END)
    .map((part, i) => (i % 2 === 0 && hasTrait(part) ? `${part.match(/^\s*/)[0]}${REMOVED}` : part))
    .join('')
  for (const pattern of WORD_PATTERNS.slice(4)) out = out.replace(pattern, REMOVED)
  out = out.replace(PRONOUNS, REMOVED)
  // "([removed])" is a removal too; runs of removals (and the punctuation between them) read as one.
  out = out.replace(new RegExp(`\\(\\s*${escape(REMOVED)}\\s*\\)`, 'g'), REMOVED)
  out = out.replace(new RegExp(`${escape(REMOVED)}(?:[\\s,;/&()+-]*${escape(REMOVED)})+`, 'g'), REMOVED)
  return out.replace(/\s+/g, ' ').trim()
}

const MAX_NOTE_CHARS = 2000
const MAX_NOTES = 20

// The only object scoring reads. Its JSON is what the model sees, and its
// hash is the score cache's key.
export function scoringInput({ job, mustHaves, candidate, notes = [] }) {
  const name = candidate?.name
  const clean = (t) => redactText(t, { name })
  const tags = (candidate?.tags || [])
    .map(clean)
    .filter((t) => t && t !== REMOVED)
    .sort()
  return {
    job: { title: String(job?.title || '') },
    mustHaves: mustHaves.map((m) => String(m).trim()).filter(Boolean),
    applicant: {
      position: clean(candidate?.position),
      company: clean(candidate?.company),
      tags,
      notes: notes
        .slice(0, MAX_NOTES)
        .map((n) => clean(n.text).slice(0, MAX_NOTE_CHARS))
        .filter((t) => t && t !== REMOVED),
    },
  }
}
