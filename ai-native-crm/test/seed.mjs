// Made-up sample data for `npm run demo` and the tests: a solo founder's
// HubSpot (25 companies, 60 contacts, 15 deals), Gmail (threads with those
// people, plus newsletters and a few strangers) and Google Calendar (past
// meetings and next week's). Every name, address and number is invented.
// Dates are relative to `now`, so the demo always looks current.

export const TENANT_ID = 'solo-founder'
export const OWNER_EMAIL = 'maya@lumenlabs.io'
export const OWNER_NAME = 'Maya Okafor'

const DAY = 86_400_000
const HOUR = 3_600_000

const COMPANIES = [
  ['Acme Robotics', 'acmerobotics.com'], ['Brightpath Health', 'brightpath.health'], ['Cobalt Freight', 'cobaltfreight.com'],
  ['Delta Studio', 'deltastudio.design'], ['Evergreen Foods', 'evergreenfoods.co'], ['Fjord Analytics', 'fjordanalytics.io'],
  ['Granite Legal', 'granitelegal.com'], ['Harbor Insurance', 'harborins.com'], ['Indigo Schools', 'indigoschools.org'],
  ['Juniper Retail', 'juniperretail.com'], ['Kite Payments', 'kitepay.com'], ['Lattice Energy', 'latticeenergy.com'],
  ['Meridian Travel', 'meridiantravel.com'], ['Northwind Dental', 'northwinddental.com'], ['Orchid Biotech', 'orchidbio.com'],
  ['Pinecone Realty', 'pineconerealty.com'], ['Quarry Media', 'quarrymedia.tv'], ['Riverstone Bank', 'riverstonebank.com'],
  ['Summit Outdoor', 'summitoutdoor.com'], ['Tidewater Labs', 'tidewaterlabs.com'], ['Umber Coffee', 'umbercoffee.com'],
  ['Vista Clinics', 'vistaclinics.com'], ['Willow Software', 'willowsoft.io'], ['Xenon Security', 'xenonsec.com'],
  ['Yellowtail Logistics', 'yellowtail.com'],
]

const FIRST = ['Ana', 'Ben', 'Chloe', 'Dev', 'Elena', 'Femi', 'Grace', 'Hiro', 'Isla', 'Jonas', 'Kira', 'Leo', 'Mina', 'Nico', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tara', 'Uma', 'Victor', 'Wen', 'Ximena', 'Yusuf', 'Zoe', 'Arjun', 'Bea', 'Caleb', 'Dana']
const LAST = ['Ruiz', 'Carter', 'Nguyen', 'Patel', 'Rossi', 'Adeyemi', 'Kim', 'Tanaka', 'Moreau', 'Berg', 'Larsen', 'Haddad', 'Silva', 'Novak', 'Farah', 'Iyer', 'Walsh', 'Costa', 'Lee', 'Shah']
const TITLES = ['CEO', 'Head of Operations', 'CTO', 'VP Sales', 'Founder', 'Product Lead']

// HubSpot's default sales pipeline, and a second one, with HubSpot's shapes
// (developers.hubspot.com/docs/api/crm/pipelines): metadata.isClosed is a string.
export function seedPipelines() {
  const stage = (id, label, order, closed, probability) => ({ id, label, displayOrder: order, metadata: { isClosed: String(closed), probability: String(probability) }, archived: false })
  return [
    {
      id: 'default',
      label: 'Sales Pipeline',
      displayOrder: 0,
      archived: false,
      stages: [
        stage('appointmentscheduled', 'Appointment Scheduled', 0, false, 0.2),
        stage('qualifiedtobuy', 'Qualified To Buy', 1, false, 0.4),
        stage('presentationscheduled', 'Presentation Scheduled', 2, false, 0.6),
        stage('decisionmakerboughtin', 'Decision Maker Bought-In', 3, false, 0.8),
        stage('contractsent', 'Contract Sent', 4, false, 0.9),
        stage('closedwon', 'Closed Won', 5, true, 1),
        stage('closedlost', 'Closed Lost', 6, true, 0),
      ],
    },
    {
      id: '7744120',
      label: 'Partnerships',
      displayOrder: 1,
      archived: false,
      stages: [stage('7744121', 'Intro', 0, false, 0.1), stage('7744122', 'Pilot', 1, false, 0.5), stage('7744123', 'Signed', 2, true, 1)],
    },
  ]
}

// Deals: [company index, name, stage, pipeline, amount, days since the last touch (null: none), next meeting in N days (null: none)]
const DEALS = [
  [0, 'Acme Robotics: fleet dashboard', 'contractsent', 'default', 48000, 2, 2],
  [1, 'Brightpath Health: pilot', 'presentationscheduled', 'default', 22000, 21, null],
  [2, 'Cobalt Freight: annual plan', 'decisionmakerboughtin', 'default', 36000, 6, null],
  [3, 'Delta Studio: design seats', 'qualifiedtobuy', 'default', 9000, 17, null],
  [4, 'Evergreen Foods: rollout', 'closedwon', 'default', 15000, 40, null],
  [5, 'Fjord Analytics: data sync', 'appointmentscheduled', 'default', 12000, 1, 3],
  [6, 'Granite Legal: renewal', 'contractsent', 'default', 18000, 25, null],
  [7, 'Harbor Insurance: claims bot', 'qualifiedtobuy', 'default', 60000, 9, 5],
  [9, 'Juniper Retail: stores pilot', 'closedlost', 'default', 8000, 30, null],
  [10, 'Kite Payments: partnership', '7744122', '7744120', 0, null, null],
  [11, 'Lattice Energy: expansion', 'presentationscheduled', 'default', 27000, 4, 1],
  [13, 'Northwind Dental: 3 clinics', 'decisionmakerboughtin', 'default', 14000, 15, null],
  [15, 'Pinecone Realty: agents', 'appointmentscheduled', 'default', 6000, 3, null],
  [19, 'Tidewater Labs: reseller', '7744121', '7744120', 0, 11, 6],
  [22, 'Willow Software: team plan', 'qualifiedtobuy', 'default', 11000, 19, null],
]

// People not in HubSpot whom the founder wrote to or met: the app suggests them.
const NEW_PEOPLE = [
  { name: 'Lena Fischer', email: 'lena@quillhq.com', sent: 2, received: 2, met: [-3] },
  { name: 'Tom Becker', email: 'tom.becker@gmail.com', sent: 1, received: 1, met: [] },
  { name: 'Aisha Bello', email: 'aisha@orbitalai.dev', sent: 0, received: 0, met: [4] },
  { name: 'Marco Vitale', email: 'marco@vitale.studio', sent: 3, received: 1, met: [] },
  { name: 'Hana Sato', email: 'hana.sato@outlook.com', sent: 1, received: 0, met: [-8] },
  // Works at a company already in HubSpot (Riverstone Bank), but is not a contact yet.
  { name: 'Peter Lund', email: 'peter@riverstonebank.com', sent: 1, received: 1, met: [] },
]

// Mail that is not a person to add: newsletters, alerts, the founder's
// colleague, and a stranger's cold pitch the founder never answered.
const NOT_PEOPLE = [
  { name: 'Product Hunt', email: 'noreply@producthunt.com', subject: 'Top products this week', category: 'CATEGORY_UPDATES' },
  { name: 'Stripe', email: 'notifications@stripe.com', subject: 'Your payout is on the way', category: null },
  { name: 'Ravi from Lumen', email: 'ravi@lumenlabs.io', subject: 'Board deck draft', category: null },
  { name: 'Growth Agency', email: 'growth@leadsfast.biz', subject: 'Quick question about your pipeline', category: null },
  { name: 'SaaS Weekly', email: 'news@saasweekly.com', subject: 'This week in SaaS', category: 'CATEGORY_PROMOTIONS' },
]

const SUBJECTS = ['Following up', 'Pricing question', 'Next steps', 'Notes from our call', 'Contract draft', 'Quick update', 'Intro', 'Re: proposal']
// The first threads with people who are not in HubSpot yet.
const FIRST_THREADS = ['Great to meet you', 'Lumen Labs x Quill', 'Coffee next week?', 'Your talk at SaaStr', 'Design partner idea', 'Intro via Sam']

// { hubspot, gmail, calendar } data for the stand-in, and the founder's address.
// `noise`: that many extra emails from senders who are not people, all in the
// last 3 days, newest first, to fill Gmail's list (the tests use it).
export function seedData({ now = Date.now(), ownerEmail = OWNER_EMAIL, noise = 0 } = {}) {
  const at = (daysAgo, hour = 10) => {
    const d = new Date(now - daysAgo * DAY)
    d.setUTCHours(hour, (daysAgo * 7) % 60, 0, 0)
    // A past date stays in the past: "today" emails are an hour ago at most.
    return daysAgo >= 0 ? Math.min(d.getTime(), now - HOUR) : d.getTime()
  }
  const companies = COMPANIES.map(([name, domain], i) => ({ id: String(1001 + i), properties: { name, domain } }))
  const contacts = []
  for (let i = 0; i < 60; i++) {
    const first = FIRST[i % FIRST.length]
    const last = LAST[(i * 7) % LAST.length]
    // Contacts 0-49 work at a company (2 each); 50-59 have none.
    const company = i < 50 ? companies[i % 25] : null
    const domain = company ? company.properties.domain : ['gmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'proton.me'][i % 5]
    const email = `${first}.${last}${company ? '' : i}@${domain}`.toLowerCase()
    contacts.push({
      id: String(201 + i),
      properties: { email, firstname: first, lastname: last, jobtitle: TITLES[i % TITLES.length], company: company?.properties.name || '' },
      associations: company ? { companies: { results: [{ id: company.id, type: 'contact_to_company' }] } } : undefined,
    })
  }
  const contactsOf = (companyIndex) => contacts.filter((c) => c.associations?.companies?.results[0].id === companies[companyIndex].id)

  const messages = []
  const events = []
  let n = 0
  const message = ({ from, to, subject, when, category = null }) => {
    n++
    messages.push({
      id: `18c${String(n).padStart(13, '0')}`,
      threadId: `18c${String(n).padStart(13, '0')}`,
      internalDate: String(when),
      // Gmail labels the founder's own mail SENT, and mail that came in INBOX.
      labelIds: from.email === ownerEmail ? ['SENT'] : ['INBOX', ...(category ? [category] : [])],
      snippet: '',
      payload: {
        headers: [
          { name: 'From', value: `"${from.name}" <${from.email}>` },
          { name: 'To', value: to.map((t) => `${t.name} <${t.email}>`).join(', ') },
          { name: 'Subject', value: subject },
          { name: 'Date', value: new Date(when).toUTCString() },
        ],
      },
    })
  }
  const owner = { name: OWNER_NAME, email: ownerEmail }
  const event = ({ title, when, people }) => {
    events.push({
      id: `evt${String(events.length + 1).padStart(4, '0')}`,
      status: 'confirmed',
      summary: title,
      start: { dateTime: new Date(when).toISOString() },
      end: { dateTime: new Date(when + HOUR / 2).toISOString() },
      organizer: { email: ownerEmail, self: true },
      attendees: [{ email: ownerEmail, displayName: OWNER_NAME, self: true, responseStatus: 'accepted' }, ...people.map((p) => ({ email: p.email, displayName: p.name, responseStatus: 'accepted' }))],
    })
  }
  const person = (c) => ({ name: `${c.properties.firstname} ${c.properties.lastname}`, email: c.properties.email })

  const deals = DEALS.map(([ci, name, stage, pipeline, amount, lastTouch, nextMeeting], i) => {
    const people = contactsOf(ci)
    const lead = people[0]
    if (lastTouch !== null) {
      // An email exchange ending `lastTouch` days ago, and an older one before it.
      message({ from: owner, to: [person(lead)], subject: SUBJECTS[i % SUBJECTS.length], when: at(lastTouch + 5, 9) })
      message({ from: person(lead), to: [owner], subject: `Re: ${SUBJECTS[i % SUBJECTS.length]}`, when: at(lastTouch, 15) })
    }
    if (nextMeeting !== null) event({ title: `${name.split(':')[0]} / Lumen Labs`, when: at(-nextMeeting, 16), people: [person(lead)] })
    return {
      id: String(5001 + i),
      properties: { dealname: name, dealstage: stage, pipeline, amount: String(amount), closedate: new Date(now + 30 * DAY).toISOString() },
      associations: {
        contacts: { results: [{ id: lead.id, type: 'deal_to_contact' }] },
        companies: { results: [{ id: companies[ci].id, type: 'deal_to_company' }] },
      },
    }
  })
  // A past meeting with the Lattice Energy team, 12 days ago.
  event({ title: 'Lattice Energy kickoff', when: at(12, 14), people: contactsOf(11).map(person) })
  // A meeting today with a contact who has no deal.
  event({ title: 'Coffee with Rosa', when: Math.max(at(0, 17), now + HOUR), people: [person(contacts[17])] })
  // A contact who wrote 2 days ago and is waiting for a reply.
  message({ from: person(contacts[30]), to: [owner], subject: 'Can we move our call?', when: at(2, 11) })

  NEW_PEOPLE.forEach((p, i) => {
    for (let k = 0; k < p.sent; k++) message({ from: owner, to: [p], subject: FIRST_THREADS[i % FIRST_THREADS.length], when: at(3 + k * 2 + i, 10) })
    for (let k = 0; k < p.received; k++) message({ from: p, to: [owner], subject: `Re: ${FIRST_THREADS[i % FIRST_THREADS.length]}`, when: at(2 + k * 2 + i, 12) })
    for (const d of p.met) event({ title: `Call with ${p.name}`, when: at(-d, 15), people: [p] })
  })
  NOT_PEOPLE.forEach((p, i) => message({ from: p, to: [owner], subject: p.subject, when: at(1 + i * 3, 8), category: p.category }))
  for (let i = 0; i < noise; i++) {
    message({ from: { name: 'Alerts', email: 'alerts@monitoring.example' }, to: [owner], subject: `Alert ${i}`, when: now - HOUR - Math.floor((i * 3 * DAY) / Math.max(noise, 1)) })
  }
  // Newest first, as Gmail lists them.
  messages.sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
  events.sort((a, b) => a.start.dateTime.localeCompare(b.start.dateTime))

  return {
    hubspot: { contacts, companies, deals, pipelines: seedPipelines(), notes: [] },
    gmail: { messages, user: { sub: '1098765', name: OWNER_NAME, email: ownerEmail, email_verified: true } },
    calendar: { events, user: { sub: '1098765', name: OWNER_NAME, email: ownerEmail, email_verified: true } },
  }
}

// The founder's three connected accounts, as Truto lists them, with each
// one's data and the scopes the app was given.
export function seedAccounts(options = {}) {
  const data = seedData(options)
  const account = (id, name, label, extra) => ({
    id,
    tenant_id: TENANT_ID,
    status: 'active',
    integration: { name, label },
    created_at: '2026-11-02T09:00:00.000Z',
    ...extra,
  })
  return [
    account('acct-hubspot', 'hubspot', 'HubSpot', {
      data: data.hubspot,
      scopes: ['crm.objects.contacts.read', 'crm.objects.contacts.write', 'crm.objects.companies.read', 'crm.objects.deals.read', 'crm.objects.deals.write'],
    }),
    account('acct-gmail', 'gmail', 'Gmail', { data: data.gmail, scopes: ['https://www.googleapis.com/auth/gmail.readonly'] }),
    account('acct-calendar', 'googlecalendar', 'Google Calendar', { data: data.calendar, scopes: ['https://www.googleapis.com/auth/calendar.readonly'] }),
  ]
}
