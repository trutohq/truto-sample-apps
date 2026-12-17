// Sample data for the tests and `npm run demo`: a recruiting team's Ashby
// (3 open jobs, 60 active applicants) and Google Calendar (5 interviewers).
// Every name, email and note is made up. Shapes follow Ashby's API reference
// (developers.ashbyhq.com/reference: job, interviewStage, application,
// candidate, note) and Google's freeBusy and events resources.
export const TENANT_ID = 'recruiting-team'

// Monday 14 December 2026, 08:00 UTC (08:00 in London). The calendars are for that week.
export const NOW = Date.parse('2026-12-14T08:00:00.000Z')

export const SAMPLE_MUST_HAVES = {
  'job-backend': ['Node.js', 'PostgreSQL', 'Kubernetes', 'Incident response'],
  'job-designer': ['Figma', 'Design systems', 'User research', 'Portfolio'],
  'job-sales': ['B2B SaaS sales', 'Salesforce', 'Quota attainment'],
}

// The interviewers, and how each one's calendar is shared with the connected Google account.
// freeBusy: "See only free/busy"; reader: "See all event details"; none: not shared.
export const INTERVIEWERS = [
  { userId: 'user-tom', firstName: 'Tom', lastName: 'Berg', email: 'tom.berg@example.com', access: 'reader' },
  { userId: 'user-priya', firstName: 'Priya', lastName: 'Shah', email: 'priya.shah@example.com', access: 'freeBusy' },
  { userId: 'user-ana', firstName: 'Ana', lastName: 'Costa', email: 'ana.costa@example.com', access: 'reader' },
  { userId: 'user-li', firstName: 'Li', lastName: 'Wei', email: 'li.wei@example.com', access: 'reader' },
  { userId: 'user-sam', firstName: 'Sam', lastName: 'Okafor', email: 'sam.okafor@example.com', access: 'none' },
]
const person = (id) => INTERVIEWERS.find((i) => i.userId === id)
const member = (id, role) => {
  const p = person(id)
  return { userId: p.userId, email: p.email, firstName: p.firstName, lastName: p.lastName, role }
}

const stage = (id, title, type, order, planId) => ({ id, title, type, orderInInterviewPlan: order, interviewPlanId: planId })
const plan = (planId, titles) =>
  titles.map(([title, type], i) => stage(`${planId}-s${i + 1}`, title, type, i, planId))

export const PLANS = {
  'plan-eng': plan('plan-eng', [
    ['Application Review', 'PreInterviewScreen'],
    ['Recruiter Screen', 'Active'],
    ['Technical Interview', 'Active'],
    ['Onsite', 'Active'],
    ['Offer', 'Offer'],
    ['Hired', 'Hired'],
    ['Archived', 'Archived'],
  ]),
  // A second plan on the backend job, for referrals: its applications move through these stages.
  'plan-eng-referral': plan('plan-eng-referral', [
    ['Referral Review', 'PreInterviewScreen'],
    ['Hiring Manager Call', 'Active'],
    ['Onsite', 'Active'],
    ['Offer', 'Offer'],
    ['Archived', 'Archived'],
  ]),
  'plan-design': plan('plan-design', [
    ['Application Review', 'PreInterviewScreen'],
    ['Portfolio Review', 'Active'],
    ['Design Exercise', 'Active'],
    ['Offer', 'Offer'],
    ['Archived', 'Archived'],
  ]),
  'plan-sales': plan('plan-sales', [
    ['Application Review', 'PreInterviewScreen'],
    ['Recruiter Screen', 'Active'],
    ['Role Play', 'Active'],
    ['Offer', 'Offer'],
    ['Archived', 'Archived'],
  ]),
}

export const JOBS = [
  {
    id: 'job-backend',
    title: 'Senior Backend Engineer',
    status: 'Open',
    defaultInterviewPlanId: 'plan-eng',
    hiringTeam: [member('user-tom', 'Hiring Manager'), member('user-priya', 'Interviewer'), member('user-sam', 'Interviewer')],
  },
  {
    id: 'job-designer',
    title: 'Product Designer',
    status: 'Open',
    defaultInterviewPlanId: 'plan-design',
    hiringTeam: [member('user-ana', 'Hiring Manager'), member('user-li', 'Interviewer')],
  },
  {
    id: 'job-sales',
    title: 'Account Executive',
    status: 'Open',
    defaultInterviewPlanId: 'plan-sales',
    hiringTeam: [member('user-li', 'Hiring Manager'), member('user-tom', 'Interviewer')],
  },
  { id: 'job-closed', title: 'Office Manager', status: 'Closed', defaultInterviewPlanId: 'plan-sales', hiringTeam: [] },
]

// Profiles that meet the must-haves to different degrees. Some notes carry
// protected traits on purpose: the app must score them as if they were not there.
const PROFILES = {
  'job-backend': [
    { position: 'Senior Software Engineer', company: 'Ledgerly', tags: ['Node.js', 'PostgreSQL', 'Kubernetes'], notes: ['Led incident response for the payments API.'] },
    { position: 'Backend Developer', company: 'Shipfast', tags: ['Node.js', 'PostgreSQL'], notes: ['Some incident handling on call.'] },
    { position: 'Java Developer', company: 'Bankwise', tags: ['Java', 'MySQL'], notes: ['No Kubernetes experience. No incident response duties so far.'] },
    { position: 'Frontend Developer', company: 'Pixelpush', tags: ['React'], notes: ['No Node.js, no PostgreSQL and no Kubernetes experience.'] },
    { position: '', company: '', tags: [], notes: [] },
    { position: 'Staff Engineer', company: 'Cloudnine', tags: ['Node.js', 'Kubernetes', 'PostgreSQL'], notes: ['Incident response lead. Back from maternity leave in January.'] },
    { position: 'Backend Engineer', company: 'Routewise', tags: ['Go', 'PostgreSQL', 'Kubernetes'], notes: ['Needs visa sponsorship. Ran incident response rotations.'] },
    { position: 'Platform Engineer', company: 'Gridline', tags: ['Node.js'], notes: ['Class of 1988. Kubernetes and PostgreSQL in production; incident response owner.'] },
  ],
  'job-designer': [
    { position: 'Senior Product Designer', company: 'Formhaus', tags: ['Figma', 'Design systems'], notes: ['Strong user research practice. Portfolio link shared.'] },
    { position: 'Visual Designer', company: 'Brightside', tags: ['Figma'], notes: ['Portfolio reviewed.'] },
    { position: 'UI Designer', company: 'Appcraft', tags: ['Sketch'], notes: ['No Figma. Not much user research.'] },
    { position: 'Marketing Assistant', company: 'Loudly', tags: [], notes: ['No Figma, no design systems work, no user research, no portfolio.'] },
    { position: '', company: '', tags: [], notes: [] },
    { position: 'Product Designer', company: 'Tidewater', tags: ['Figma', 'User research'], notes: ['Uses a wheelchair and asked for step-free access to the office. Design systems at scale. Portfolio attached.'] },
  ],
  'job-sales': [
    { position: 'Account Executive', company: 'Stackly', tags: ['Salesforce', 'B2B', 'SaaS'], notes: ['Sales lead. Quota attainment 120% two years running.'] },
    { position: 'Sales Representative', company: 'Growthly', tags: ['HubSpot'], notes: ['B2B sales at a SaaS startup.'] },
    { position: 'Retail Manager', company: 'Shopwell', tags: [], notes: ['Never used Salesforce. Missed quota last year.'] },
    { position: 'Barista', company: 'Bean There', tags: [], notes: ['No B2B experience, no Salesforce, no quota.'] },
    { position: '', company: '', tags: [], notes: [] },
    { position: 'Enterprise AE', company: 'Dealflow', tags: ['Salesforce'], notes: ['Veteran of the US Army. B2B SaaS sales, quota attainment every quarter.'] },
  ],
}

const FIRST = [
  'Alex', 'Jordan', 'Casey', 'Riley', 'Morgan', 'Taylor', 'Jamie', 'Avery', 'Quinn', 'Rowan', 'Skyler', 'Emerson', 'Finley', 'Harper', 'Kai',
  'Logan', 'Marlow', 'Noor', 'Oakley', 'Parker', 'Reese', 'Sage', 'Tatum', 'Wren', 'Arden', 'Blair', 'Cameron', 'Dakota', 'Ellis', 'Hayden',
]
const LAST = ['Adler', 'Brook', 'Carver', 'Dunn', 'Ember', 'Frost', 'Gale', 'Hollis', 'Ives', 'Jett', 'Keane', 'Lark', 'Moss', 'North', 'Orr', 'Pike', 'Reyes', 'Stone', 'Thorne', 'Vale']

const COUNTS = { 'job-backend': 24, 'job-designer': 18, 'job-sales': 18 }
const DAY = 86_400_000

export function seedAshby({ now = NOW } = {}) {
  const applications = []
  const candidates = []
  const notes = []
  let n = 0
  for (const job of JOBS.filter((j) => j.status === 'Open')) {
    const profiles = PROFILES[job.id]
    for (let i = 0; i < COUNTS[job.id]; i++) {
      n++
      const first = FIRST[n % FIRST.length]
      const last = LAST[(n * 7) % LAST.length]
      const name = `${first} ${last}`
      const profile = profiles[i % profiles.length]
      const candidateId = `cand-${String(n).padStart(3, '0')}`
      const email = `${first}.${last}${n}@example.com`.toLowerCase()
      // Every fifth backend applicant came by referral, on the referral plan.
      const planId = job.id === 'job-backend' && i % 5 === 4 ? 'plan-eng-referral' : job.defaultInterviewPlanId
      const stages = PLANS[planId]
      const current = stages[i % 3 === 2 ? 1 : 0]
      candidates.push({
        id: candidateId,
        name,
        primaryEmailAddress: { value: email, type: 'Personal', isPrimary: true },
        emailAddresses: [{ value: email, type: 'Personal', isPrimary: true }],
        primaryPhoneNumber: { value: `+44 20 7946 ${String(1000 + n).slice(-4)}`, type: 'Mobile', isPrimary: true },
        phoneNumbers: [],
        position: profile.position,
        company: profile.company,
        school: 'Example University',
        tags: profile.tags.map((title, t) => ({ id: `tag-${t}-${title}`, title })),
        location: { locationSummary: 'London, United Kingdom' },
      })
      profile.notes.forEach((text, k) =>
        notes.push({ id: `note-${candidateId}-${k}`, candidateId, content: `<p>${text}</p>`, createdAt: new Date(now - (k + 2) * DAY).toISOString() })
      )
      applications.push({
        id: `app-${String(n).padStart(3, '0')}`,
        status: 'Active',
        candidate: { id: candidateId, name, primaryEmailAddress: { value: email, type: 'Personal', isPrimary: true } },
        currentInterviewStage: current,
        job: { id: job.id, title: job.title },
        createdAt: new Date(now - ((n % 20) + 1) * DAY).toISOString(),
      })
    }
  }
  // Applications the app must not list: archived, hired, and one for the closed job.
  const extra = (id, status, jobId, stageOf) => {
    const c = candidates[Number(id.slice(-3)) % candidates.length]
    applications.push({
      id,
      status,
      candidate: { id: c.id, name: c.name, primaryEmailAddress: c.primaryEmailAddress },
      currentInterviewStage: stageOf,
      job: { id: jobId, title: JOBS.find((j) => j.id === jobId).title },
      createdAt: new Date(now - 40 * DAY).toISOString(),
    })
  }
  extra('app-901', 'Archived', 'job-backend', PLANS['plan-eng'].at(-1))
  extra('app-902', 'Hired', 'job-sales', PLANS['plan-sales'][3])
  extra('app-903', 'Active', 'job-closed', PLANS['plan-sales'][0])
  return {
    jobs: structuredClone(JOBS),
    plans: structuredClone(PLANS),
    applications,
    candidates,
    notes,
    // Ashby API key permissions (Truto's Ashby guide).
    permissions: ['jobsRead', 'candidatesRead', 'interviewsRead', 'candidatesWrite'],
  }
}

// The interviewers' week, in UTC (London's time in December).
const at = (day, time) => `2026-12-${String(14 + day).padStart(2, '0')}T${time}:00.000Z`
const busyEvent = (id, day, from, to, extra = {}) => ({ id, status: 'confirmed', start: { dateTime: at(day, from) }, end: { dateTime: at(day, to) }, ...extra })

export function seedCalendars() {
  const tom = [0, 1, 2, 3, 4].map((d) => busyEvent(`tom-standup-${d}`, d, '09:30', '10:00'))
  tom.push(busyEvent('tom-1', 0, '14:00', '15:00'))
  tom.push(busyEvent('tom-2', 2, '10:00', '12:00'))
  // These three leave the time free: cancelled, marked "free", and declined.
  tom.push(busyEvent('tom-cancelled', 0, '10:00', '11:00', { status: 'cancelled' }))
  tom.push(busyEvent('tom-free', 1, '09:00', '17:00', { transparency: 'transparent' }))
  tom.push(busyEvent('tom-declined', 3, '09:00', '12:00', { attendees: [{ email: 'tom.berg@example.com', self: true, responseStatus: 'declined' }] }))
  const priya = [0, 1, 2, 3, 4].map((d) => busyEvent(`priya-sync-${d}`, d, '16:00', '16:30'))
  priya.push(busyEvent('priya-1', 0, '09:00', '12:00'))
  priya.push(busyEvent('priya-2', 1, '13:00', '17:00'))
  const ana = [{ id: 'ana-offsite', status: 'confirmed', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }, busyEvent('ana-1', 1, '11:00', '12:00')]
  const li = [{ id: 'li-leave', status: 'confirmed', start: { date: '2026-12-18' }, end: { date: '2026-12-19' } }, busyEvent('li-1', 2, '09:00', '10:30')]
  const events = { 'tom.berg@example.com': tom, 'priya.shah@example.com': priya, 'ana.costa@example.com': ana, 'li.wei@example.com': li, 'sam.okafor@example.com': [] }
  return Object.fromEntries(INTERVIEWERS.map((i) => [i.email, { access: i.access, events: events[i.email] }]))
}

export function seedAccounts({ now = NOW, tenantId = TENANT_ID } = {}) {
  return [
    {
      id: 'acct-ashby',
      tenant_id: tenantId,
      status: 'active',
      environment_id: 'env-1',
      integration: { name: 'ashby', label: 'Ashby' },
      created_at: '2026-11-01T00:00:00.000Z',
      data: seedAshby({ now }),
    },
    {
      id: 'acct-gcal',
      tenant_id: tenantId,
      status: 'active',
      environment_id: 'env-1',
      integration: { name: 'googlecalendar', label: 'Google Calendar' },
      created_at: '2026-11-01T00:00:00.000Z',
      data: { calendars: seedCalendars() },
    },
  ]
}
