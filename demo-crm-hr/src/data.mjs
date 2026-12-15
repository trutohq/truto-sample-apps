// Made-up CRM and HR records, built from a fixed seed.
//
// Every record is fake: the names come from short word lists and every
// email address is on an `.example` domain, which can never receive mail.
// The same seed always gives the same records with the same ids. Dates are
// counted in days from the current UTC day, so the data always looks recent
// and nothing has to be stored or reset.

const SEED = 20261215

export function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST_NAMES = [
  'Ada', 'Bilal', 'Chen', 'Dara', 'Elif', 'Femi', 'Greta', 'Hiro', 'Ines', 'Jonas',
  'Kavya', 'Lena', 'Mateo', 'Nadia', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sami', 'Tomas',
  'Uma', 'Viktor', 'Wen', 'Ximena', 'Yusuf', 'Zara', 'Aiko', 'Bruno', 'Carmen', 'Dev',
]
const LAST_NAMES = [
  'Abara', 'Bergström', 'Castillo', 'Dubois', 'Eriksen', 'Fontaine', 'Gupta', 'Haddad',
  'Ivanova', 'Jensen', 'Kowalski', 'Lindqvist', 'Moreau', 'Nakamura', 'Okafor', 'Petrov',
  'Quispe', 'Rossi', 'Sato', 'Tanaka', 'Uddin', 'Varga', 'Weber', 'Xu', 'Yilmaz', 'Zhou',
]
const COMPANY_WORDS = [
  'Amber', 'Birch', 'Cobalt', 'Delta', 'Ember', 'Fable', 'Granite', 'Harbor', 'Iris',
  'Juniper', 'Kestrel', 'Lumen', 'Maple', 'Nimbus', 'Orchid', 'Pioneer', 'Quarry',
  'Ridge', 'Summit', 'Tidal', 'Upland', 'Vertex', 'Willow', 'Yarrow', 'Zephyr',
]
const COMPANY_SUFFIXES = ['Labs', 'Systems', 'Foods', 'Logistics', 'Health', 'Studio', 'Energy', 'Robotics']
const INDUSTRIES = ['Software', 'Retail', 'Healthcare', 'Manufacturing', 'Logistics', 'Finance', 'Education', 'Energy']
const CITIES = [
  ['Lisbon', 'PT'], ['Toronto', 'CA'], ['Austin', 'US'], ['Berlin', 'DE'], ['Nairobi', 'KE'],
  ['Melbourne', 'AU'], ['Bengaluru', 'IN'], ['Osaka', 'JP'], ['Bogotá', 'CO'], ['Dublin', 'IE'],
]
const CONTACT_TITLES = ['CEO', 'CTO', 'Head of Sales', 'Operations Manager', 'Buyer', 'VP Finance', 'IT Lead', 'Founder']
const DEAL_STAGES = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
const NOTE_TOPICS = [
  ['Intro call', 'Walked through their current setup and what they want to change this quarter.'],
  ['Pricing question', 'Asked how the price changes with more seats. Sent the price sheet.'],
  ['Demo follow-up', 'They liked the reporting. Want a second demo for their finance team.'],
  ['Security review', 'Shared the security answers. Waiting on their IT lead.'],
  ['Renewal', 'Renewal is next quarter. Budget looks the same as last year.'],
  ['Onboarding', 'Kick-off booked. Two admins will join the first session.'],
]
const DEPARTMENTS = [
  ['Engineering', 'Builds and runs the product.'],
  ['Sales', 'Finds and closes new customers.'],
  ['Customer Success', 'Helps customers get value after they buy.'],
  ['Marketing', 'Tells people about the product.'],
  ['Finance', 'Pays the bills and plans the budget.'],
  ['People', 'Hiring, onboarding and time off.'],
  ['Platform', 'The shared systems engineering builds on.', 'dep_01'],
  ['Design', 'Product and brand design.', 'dep_01'],
]
const JOB_TITLES = {
  dep_01: ['Software Engineer', 'Senior Software Engineer', 'Engineering Manager'],
  dep_02: ['Account Executive', 'Sales Development Rep', 'Sales Manager'],
  dep_03: ['Customer Success Manager', 'Support Specialist'],
  dep_04: ['Content Marketer', 'Marketing Manager'],
  dep_05: ['Accountant', 'Finance Manager'],
  dep_06: ['Recruiter', 'People Partner'],
  dep_07: ['Site Reliability Engineer', 'Platform Engineer'],
  dep_08: ['Product Designer', 'Brand Designer'],
}
const WORK_LOCATIONS = ['Remote', 'Lisbon office', 'Toronto office', 'Austin office']
const TIME_OFF_TYPES = ['vacation', 'sick', 'personal', 'parental']
const TIME_OFF_STATUSES = ['pending', 'approved', 'approved', 'declined', 'cancelled']

export const COUNTS = Object.freeze({
  users: 6,
  companies: 30,
  contacts: 120,
  deals: 60,
  notes: 100,
  departments: DEPARTMENTS.length,
  employees: 80,
  time_off: 60,
})

function pad(n, width) {
  return String(n).padStart(width, '0')
}

function slug(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const DAY_MS = 24 * 60 * 60 * 1000

// `today` is midnight UTC of the day the data is for.
function dateTime(today, daysAgo, rand) {
  const ms = today - daysAgo * DAY_MS + Math.floor(rand() * DAY_MS)
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function dateOnly(today, daysFromToday) {
  return new Date(today + daysFromToday * DAY_MS).toISOString().slice(0, 10)
}

export function utcDay(now = new Date()) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
}

export function buildDataset(today) {
  const rand = mulberry32(SEED)
  const pick = (list) => list[Math.floor(rand() * list.length)]
  const int = (min, max) => min + Math.floor(rand() * (max - min + 1))
  const stamps = (oldestDaysAgo) => {
    const createdDaysAgo = int(30, oldestDaysAgo)
    const updatedDaysAgo = int(0, Math.min(29, createdDaysAgo))
    return {
      created_at: dateTime(today, createdDaysAgo, rand),
      updated_at: dateTime(today, updatedDaysAgo, rand),
    }
  }

  const users = []
  for (let i = 1; i <= COUNTS.users; i++) {
    const first = FIRST_NAMES[(i * 7) % FIRST_NAMES.length]
    const last = LAST_NAMES[(i * 5) % LAST_NAMES.length]
    users.push({
      id: `usr_${pad(i, 3)}`,
      name: `${first} ${last}`,
      email: `${slug(first)}.${slug(last)}@demo-crm.example`,
      active: i !== COUNTS.users,
      ...stamps(900),
    })
  }
  const activeUsers = users.filter((u) => u.active)

  const companies = []
  const companyNames = new Set()
  for (let i = 1; i <= COUNTS.companies; i++) {
    let name
    do {
      name = `${pick(COMPANY_WORDS)} ${pick(COMPANY_SUFFIXES)}`
    } while (companyNames.has(name))
    companyNames.add(name)
    const [city, country] = pick(CITIES)
    const domain = `${slug(name)}.example`
    companies.push({
      id: `com_${pad(i, 3)}`,
      name,
      domain,
      website: `https://www.${domain}`,
      industry: pick(INDUSTRIES),
      employee_count: int(5, 2000),
      phone: `+1-555-01${pad(int(0, 99), 2)}`,
      city,
      country,
      description: `${name} is a made-up ${city} company used for demos.`,
      owner_id: pick(activeUsers).id,
      ...stamps(700),
    })
  }

  const contacts = []
  for (let i = 1; i <= COUNTS.contacts; i++) {
    const company = companies[(i - 1) % companies.length]
    const first = pick(FIRST_NAMES)
    const last = pick(LAST_NAMES)
    contacts.push({
      id: `con_${pad(i, 3)}`,
      first_name: first,
      last_name: last,
      email: `${slug(first)}.${slug(last)}${i}@${company.domain}`,
      phone: `+1-555-02${pad(int(0, 99), 2)}`,
      title: pick(CONTACT_TITLES),
      company_id: company.id,
      owner_id: company.owner_id,
      ...stamps(600),
    })
  }

  const deals = []
  for (let i = 1; i <= COUNTS.deals; i++) {
    const company = pick(companies)
    const companyContacts = contacts.filter((c) => c.company_id === company.id)
    const stage = pick(DEAL_STAGES)
    const status = stage === 'won' ? 'won' : stage === 'lost' ? 'lost' : 'open'
    const dealStamps = stamps(400)
    // A closed deal closed between the day it was made and yesterday.
    const createdDaysAgo = Math.ceil((today - Date.parse(dealStamps.created_at)) / DAY_MS)
    deals.push({
      id: `deal_${pad(i, 3)}`,
      name: `${company.name}: ${pick(['New licences', 'Expansion', 'Renewal', 'Pilot'])}`,
      amount: int(20, 900) * 100,
      currency: 'USD',
      stage,
      status,
      close_date: status === 'open' ? dateOnly(today, int(5, 120)) : dateOnly(today, -int(1, createdDaysAgo)),
      company_id: company.id,
      contact_id: companyContacts.length ? pick(companyContacts).id : null,
      owner_id: company.owner_id,
      ...dealStamps,
    })
  }

  const notes = []
  for (let i = 1; i <= COUNTS.notes; i++) {
    const company = pick(companies)
    const companyContacts = contacts.filter((c) => c.company_id === company.id)
    const companyDeals = deals.filter((d) => d.company_id === company.id)
    const [title, body] = pick(NOTE_TOPICS)
    notes.push({
      id: `note_${pad(i, 3)}`,
      title,
      body,
      company_id: company.id,
      contact_id: companyContacts.length && rand() < 0.7 ? pick(companyContacts).id : null,
      deal_id: companyDeals.length && rand() < 0.5 ? pick(companyDeals).id : null,
      owner_id: company.owner_id,
      ...stamps(300),
    })
  }

  const departments = DEPARTMENTS.map(([name, description, parentId], index) => ({
    id: `dep_${pad(index + 1, 2)}`,
    name,
    description,
    parent_id: parentId ?? null,
    ...stamps(1500),
  }))

  const employees = []
  for (let i = 1; i <= COUNTS.employees; i++) {
    const department = departments[(i - 1) % departments.length]
    const first = pick(FIRST_NAMES)
    const last = pick(LAST_NAMES)
    const startDaysAgo = int(40, 2500)
    const roll = rand()
    const employmentStatus = roll < 0.85 ? 'active' : roll < 0.93 ? 'on_leave' : 'terminated'
    employees.push({
      id: `emp_${pad(i, 3)}`,
      employee_number: `E-${pad(1000 + i, 4)}`,
      first_name: first,
      last_name: last,
      work_email: `${slug(first)}.${slug(last)}${i}@demo-hr.example`,
      phone: `+1-555-03${pad(int(0, 99), 2)}`,
      job_title: pick(JOB_TITLES[department.id]),
      department_id: department.id,
      // The first employee of each department leads it and has no manager.
      manager_id: i <= departments.length ? null : `emp_${pad(((i - 1) % departments.length) + 1, 3)}`,
      employment_status: employmentStatus,
      employment_type: pick(['full_time', 'full_time', 'full_time', 'part_time', 'contractor']),
      start_date: dateOnly(today, -startDaysAgo),
      termination_date: employmentStatus === 'terminated' ? dateOnly(today, -int(1, 30)) : null,
      work_location: pick(WORK_LOCATIONS),
      ...stamps(Math.max(31, startDaysAgo)),
    })
  }

  const timeOff = []
  for (let i = 1; i <= COUNTS.time_off; i++) {
    const employee = employees[int(0, employees.length - 1)]
    const startIn = int(-60, 90)
    const days = int(1, 10)
    const decided = startIn < 0 && rand() < 0.5 ? 'approved' : pick(TIME_OFF_STATUSES)
    // A department lead has no manager to decide, so their requests stay pending.
    const status = employee.manager_id ? decided : 'pending'
    timeOff.push({
      id: `tor_${pad(i, 3)}`,
      employee_id: employee.id,
      type: pick(TIME_OFF_TYPES),
      status,
      start_date: dateOnly(today, startIn),
      end_date: dateOnly(today, startIn + days - 1),
      days,
      note: pick([null, 'Family trip', 'Doctor visit', 'Moving house', 'Conference']),
      approver_id: status === 'pending' ? null : employee.manager_id,
      ...stamps(120),
    })
  }

  return {
    crm: { users, companies, contacts, deals, notes },
    hr: { departments, employees, 'time-off': timeOff },
  }
}

let cached = { day: null, data: null }

// The dataset for the current UTC day, built once per day per instance.
export function datasetFor(now = new Date()) {
  const day = utcDay(now)
  if (cached.day !== day) cached = { day, data: buildDataset(day) }
  return cached.data
}
