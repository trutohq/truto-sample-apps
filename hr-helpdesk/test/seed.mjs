// A made-up company for the tests and `npm run demo`: 40 staff in BambooHR
// with time-off balances, and a Handbook folder of 10 policy docs in Google
// Drive. No real person or company. First names are never common words or
// months (no May, Grace, Will or Mark), so the colleague-name rule can't fire
// on an ordinary sentence.
export const TENANT_ID = 'hr-team'
export const HANDBOOK_FOLDER = 'fld_handbook_1'

const FIRST = [
  'Priya', 'Tomasz', 'Amara', 'Kenji', 'Oluwaseun', 'Ingrid', 'Rafael', 'Siobhan', 'Dmitri', 'Leilani',
  'Anouk', 'Bastian', 'Chiara', 'Desmond', 'Eszter', 'Farid', 'Gulnara', 'Hamish', 'Ifeoma', 'Joaquin',
  'Katarzyna', 'Lorcan', 'Mireille', 'Nikhil', 'Oksana', 'Pradeep', 'Quentin', 'Rosalind', 'Sven', 'Thandiwe',
  'Ulrich', 'Valentina', 'Wendell', 'Ximena', 'Yusuf', 'Zofia', 'Anselm', 'Bronwyn', 'Caius', 'Dagny',
]
const LAST = [
  'Raman', 'Kowalczyk', 'Okafor', 'Tanaka', 'Adeyemi', 'Lindqvist', 'Moreira', 'Gallagher', 'Volkov', 'Kahale',
  'Visser', 'Hoffmann', 'Bianchi', 'Achterberg', 'Farkas', 'Haddad', 'Iskakova', 'MacLeod', 'Nwosu', 'Castellanos',
  'Wiśniewska', 'Brennan', 'Dufresne', 'Kulkarni', 'Hrytsenko', 'Venkatesan', 'Delacroix', 'Ashworth', 'Halvorsen', 'Mthembu',
  'Brandauer', 'Ferrante', 'Okonkwo', 'Quispe', 'Demir', 'Nowakowska', 'Esterházy', 'Llewellyn', 'Varga', 'Solberg',
]
const ROLES = [
  ['Engineering', 'Software Engineer'], ['Engineering', 'Engineering Manager'], ['Sales', 'Account Executive'], ['Sales', 'Sales Lead'],
  ['Support', 'Support Specialist'], ['Finance', 'Accountant'], ['People', 'HR Partner'], ['Design', 'Product Designer'],
  ['Marketing', 'Content Lead'], ['Operations', 'Office Manager'],
]

export function seedEmployees() {
  return FIRST.map((firstName, i) => {
    const [department, jobTitle] = ROLES[i % ROLES.length]
    return { id: String(101 + i), firstName, lastName: LAST[i], displayName: `${firstName} ${LAST[i]}`, jobTitle, department, workEmail: `${firstName.toLowerCase()}@example.com` }
  })
}

// BambooHR's time-off calculator rows, per employee id (made-up numbers).
export function seedBalances(employees) {
  const out = {}
  employees.forEach((e, i) => {
    out[e.id] = [
      { timeOffType: '78', name: 'Vacation', units: 'days', balance: String(5 + ((i * 7) % 20) + (i % 2 ? 0.5 : 0)), usedYearToDate: String((i * 3) % 12) },
      { timeOffType: '79', name: 'Sick', units: 'days', balance: String(4 + (i % 7)), usedYearToDate: String(i % 4) },
    ]
  })
  return out
}

const DOCS = [
  ['Annual leave', `Everyone gets 25 days of annual leave a year, plus public holidays. Leave builds up monthly from your start date.

Book leave in BambooHR at least two weeks ahead for anything longer than three days. Your manager approves it.

You can carry up to 5 unused days into the next year. Carried days must be used by 31 March.`],
  ['Sick leave', `If you are ill, tell your manager before 10am on your first day off. Record the day in BambooHR as sick leave.

You get 10 paid sick days a year. For more than 5 days in a row, send HR a doctor's note.

Sick leave does not come out of your annual leave.`],
  ['Parental leave', `Birth parents get 26 weeks of parental leave at full pay. Other parents, including adoptive parents, get 16 weeks at full pay.

Tell HR at least 15 weeks before the expected date. You can take the leave in up to three blocks within a year of the birth or adoption.

You keep building annual leave while you are on parental leave.`],
  ['Remote work', `You can work from home up to three days a week. Agree your office days with your team.

Working from another country needs HR's approval first, for up to 20 working days a year.

The company pays for a desk chair and a monitor for your home desk once every three years.`],
  ['Expenses', `Claim work expenses in the finance tool within 30 days, with a receipt.

Travel: book economy fares. The company pays for a taxi, to the airport too, when no train or bus goes there, or after 9pm. Meals on work trips are covered up to 40 a day.

Your manager approves each claim. Claims are repaid with the next monthly pay run.`],
  ['Pay and payroll dates', `Payday is the last working day of each month. If it falls on a weekend or a public holiday, you are paid the working day before.

Payslips are in BambooHR from two days before payday.

For a question about the amount on your payslip, contact HR: the helpdesk sends it to them.`],
  ['Public holidays', `The office is closed on the public holidays of the country you work in. They do not come out of your annual leave.

If you must work on a public holiday, take another day off within a month instead.`],
  ['Code of conduct', `Treat everyone with respect. Bullying, harassment and discrimination are not allowed.

Report a concern to your manager or to HR. You can also report anonymously through the ethics form. No one is punished for raising a concern in good faith.`],
  ['Learning budget', `Each person has a learning budget of 1,000 a year for courses, books and conferences.

Agree what you spend it on with your manager first. Unused budget does not carry over.

You also get two learning days a year to study.`],
  ['Equipment and IT', `You get a laptop on your first day. Report a lost or stolen laptop to IT within 24 hours.

Install only approved software. Lock your screen when you leave your desk.

When you leave the company, return your laptop and badge on your last day.`],
]

export function seedDocs() {
  return DOCS.map(([name, text], i) => ({
    id: `doc_${i + 1}`,
    name,
    mimeType: 'application/vnd.google-apps.document',
    parents: [HANDBOOK_FOLDER],
    trashed: false,
    modifiedTime: '2026-11-01T09:00:00.000Z',
    webViewLink: `https://docs.google.com/document/d/doc_${i + 1}/edit`,
    text,
  }))
}

// The two connected accounts, as Truto lists them.
export function seedAccounts() {
  const employees = seedEmployees()
  return [
    {
      id: 'ia_bamboohr_1',
      tenant_id: TENANT_ID,
      status: 'active',
      integration: { name: 'bamboohr', label: 'BambooHR' },
      data: { employees, balances: seedBalances(employees) },
    },
    {
      id: 'ia_googledrive_1',
      tenant_id: TENANT_ID,
      status: 'active',
      integration: { name: 'googledrive', label: 'Google Drive' },
      scopes: ['https://www.googleapis.com/auth/drive.readonly'],
      data: {
        files: [
          { id: HANDBOOK_FOLDER, name: 'Handbook', mimeType: 'application/vnd.google-apps.folder', parents: ['root'], trashed: false, modifiedTime: '2026-11-01T09:00:00.000Z' },
          ...seedDocs(),
        ],
      },
    },
  ]
}
