// What scoring sees about an applicant, and nothing else. Protected traits
// are taken out here, before the model is called, so two applicants who
// differ only in them send the same bytes (test/redact.test.mjs checks it).
//
// Left out whole: name, email addresses, phone numbers, social links, photo,
// location, source and school (a school's name can stand for religion,
// gender or race). Sent: the job title, the must-haves, the current
// position, company, tags and the notes in Ashby, each through redactText.
//
// redactText removes, as "[removed]":
// - the applicant's own name, emails, phone numbers and web links;
// - gender: pronouns, honorifics, gendered words, gender identity;
// - age: "34 years old", "aged 52", "born 1980", any year from 1940 to 2039
//   (birth, graduation and "class of" years), generation words;
// - marital and family status, pregnancy and parental leave;
// - race, colour and ethnicity; religion; national origin and citizenship
//   (visa, sponsorship, citizenship, "born in …");
// - disability and health; sexual orientation; veteran and military status.
// Nationality adjectives ("Spanish") stay, since they also name languages a
// job may ask for; the scoring instruction tells Claude to ignore any trait
// that gets through.
export const REMOVED = '[removed]'

const words = (list) => list.map((w) => w.trim()).filter(Boolean)

// Each entry is a word or phrase; spaces match any spacing or a hyphen.
const TRAIT_PHRASES = {
  gender: words([
    'he', 'she', 'him', 'her', 'his', 'hers', 'himself', 'herself', 'mr', 'mrs', 'ms', 'miss', 'mx', 'sir', 'madam', 'ma\'am',
    'man', 'woman', 'men', 'women', 'male', 'female', 'boy', 'girl', 'boys', 'girls', 'gentleman', 'gentlemen', 'lady', 'ladies',
    'guy', 'gal', 'transgender', 'trans', 'nonbinary', 'non binary', 'cisgender', 'gender', 'pronouns', 'she her', 'he him', 'they them',
  ]),
  family: words([
    'married', 'divorced', 'widowed', 'widow', 'widower', 'spouse', 'wife', 'husband', 'fiance', 'fiancee',
    'mother', 'father', 'mom', 'mum', 'dad', 'parent', 'parents', 'son', 'daughter', 'sons', 'daughters', 'child', 'children', 'kids',
    'pregnant', 'pregnancy', 'expecting a baby', 'maternity', 'paternity', 'parental leave', 'maternity leave', 'paternity leave',
    'childcare', 'family status', 'marital status',
  ]),
  age: words([
    'young', 'younger', 'youthful', 'elderly', 'older worker', 'retired', 'retiree', 'retirement', 'millennial', 'millennials',
    'boomer', 'boomers', 'gen z', 'gen x', 'generation z', 'digital native', 'date of birth', 'birthday', 'dob',
  ]),
  race: words([
    'black', 'white', 'asian', 'hispanic', 'latino', 'latina', 'latinx', 'latine', 'african american', 'caucasian',
    'native american', 'indigenous', 'aboriginal', 'pacific islander', 'alaska native', 'arab', 'middle eastern', 'biracial',
    'mixed race', 'person of color', 'people of color', 'poc', 'bipoc', 'ethnicity', 'ethnic', 'racial', 'skin colour', 'skin color',
  ]),
  religion: words([
    'religion', 'religious', 'faith', 'christian', 'catholic', 'protestant', 'evangelical', 'mormon', 'muslim', 'islam', 'islamic',
    'jewish', 'judaism', 'jew', 'hindu', 'hinduism', 'buddhist', 'buddhism', 'sikh', 'atheist', 'agnostic', 'church', 'mosque',
    'synagogue', 'temple', 'hijab', 'kippah', 'yarmulke', 'turban', 'sabbath', 'ramadan', 'halal', 'kosher', 'prayer', 'pray',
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
    'gay', 'lesbian', 'bisexual', 'queer', 'lgbt', 'lgbtq', 'lgbtqia', 'homosexual', 'heterosexual', 'sexual orientation', 'pride',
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

const PATTERNS = [
  /[\w.+-]+@[\w-]+(\.[\w-]+)+/g, // emails
  /\b(?:https?:\/\/|www\.)\S+/gi, // links
  /\b[\w-]+\.(?:com|io|net|org|me|dev|co)\/\S*/gi, // bare links (linkedin.com/in/…)
  /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g, // phone numbers
  /\b\d{1,3}\s*(?:-\s*)?(?:years?|yrs?|y\/o)[\s-]*old\b/gi, // 34 years old, 34-year-old
  /\b\d{1,3}\s*y\/?o\b/gi, // 34yo, 34 y/o
  /\b(?:age|aged|ages)\s*:?\s*\d{1,3}\b/gi, // age 52, aged: 52
  /\b(?:in\s+(?:my|their|his|her)\s+)?(?:early|mid|late)?[\s-]*(?:twenties|thirties|forties|fifties|sixties|seventies)\b/gi,
  /\b(?:in\s+(?:my|their|his|her)\s+)\d0s\b/gi, // in my 50s
  /\b(?:born|b\.)\s+(?:in\s+|on\s+)?[A-Z][\w-]*(?:\s+[A-Z][\w-]*)?/g, // born in Lagos, born 1980 (the year goes below)
  /\b(?:class\s+of|graduated(?:\s+in)?|grad(?:uation)?(?:\s+year)?:?|alumn(?:us|a|i|ae))\s*'?\d{2,4}\b/gi, // class of '88
  /'\d{2}\b/g, // '88
  /\b(?:19[4-9]\d|20[0-3]\d)s?\b/g, // any year from 1940 to 2039, and decades (1980s)
]

// The applicant's own name parts, as whole words.
function nameRule(name) {
  const parts = String(name || '')
    .split(/[\s,.'’-]+/)
    .filter((p) => p.length >= 2)
    .map(escape)
  return parts.length ? new RegExp(`(?<!\\w)(?:${parts.join('|')})(?!\\w)`, 'gi') : null
}

export function redactText(text, { name } = {}) {
  let out = String(text || '')
  const own = nameRule(name)
  if (own) out = out.replace(own, REMOVED)
  for (const pattern of PATTERNS) out = out.replace(pattern, REMOVED)
  out = out.replace(TRAITS, REMOVED)
  // "born" alone, after its place went.
  out = out.replace(/\bborn\b/gi, REMOVED)
  // Runs of removals (and the punctuation between them) read as one.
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
