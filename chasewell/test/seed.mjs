// Sample data for Northwind Dental, a dental supply company whose customers
// are dental practices. Dates are relative to `today`, so the demo always
// has invoices in every ageing bucket. All emails use the reserved .example domain.

export const TENANT_ID = 'northwind-dental'
export const HUBSPOT_ACCOUNT_ID = '1ba1f401-7183-47c5-9e39-e8e257e3c795'
export const QUICKBOOKS_ACCOUNT_ID = '2ca2f402-8294-48d6-af4a-f9f368f4d896'

const DAY = 86_400_000
const shift = (today, days) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

// [QuickBooks customer, HubSpot contact or null, invoices as [number, amount, days overdue (negative: due in)]]
const BOOK = [
  [{ name: 'Brightside Family Dentistry', email: 'maya.patel@brightsidedental.example', phone: '(503) 555-0142' },
    { first: 'Maya', last: 'Patel', title: 'Practice owner' }, [['1015', 954.75, 72], ['1031', 1240, 18]]],
  [{ name: 'Cedar Grove Orthodontics', email: 'LUCAS.MOREAU@CedarGroveOrtho.example', phone: '(503) 555-0187' },
    { first: 'Lucas', last: 'Moreau', title: 'Office manager', email: 'lucas.moreau@cedargroveortho.example' }, [['1022', 3480, 45]]],
  [{ name: 'Lakeview Pediatric Dental', email: 'anna.kowalski@lakeviewkids.example' },
    { first: 'Anna', last: 'Kowalski', title: 'Practice manager' }, [['1027', 610.2, 24], ['1040', 1890, -12]]],
  [{ name: 'Summit Smiles Dental Group', email: 'billing@summitsmiles.example', phone: '(206) 555-0119' },
    { first: 'Priya', last: 'Raman', title: 'Accounts payable lead' }, [['1009', 5120, 96]]],
  [{ name: 'Harbor Smiles Downtown', email: 'accounts@harborsmiles.example' }, null, [['1026', 1310, 28]]],
  [{ name: 'Harbor Smiles Eastside', email: 'Accounts@HarborSmiles.example' }, null, [['1030', 845.5, 15]]],
  [{ name: 'Oakridge Endodontics', email: 'james.whitfield@oakridgeendo.example' },
    { first: 'James', last: 'Whitfield', title: 'Endodontist' }, [['1035', 780, 9]]],
  [{ name: 'Riverside Dental Care' }, null, [['1029', 1325.5, 33]]],
  [{ name: 'Willow Creek Dental', email: 'hello@willowcreekdental.example' },
    { first: 'Sofia', last: 'Alvarez', title: 'Office manager' }, [['1038', 2215, -20]]],
  [{ name: 'Pinecrest Implant Center', email: 'dr.okafor@pinecrestimplants.example', phone: '(971) 555-0164' },
    { first: 'Chidi', last: 'Okafor', title: 'Lead surgeon' }, [['1018', 4050, 64], ['1033', 925, 22]]],
  [{ name: 'Maple Street Dentistry', email: 'frontdesk@maplestreetdds.example' },
    { first: 'Grace', last: 'Lindqvist', title: 'Front desk' }, [['1012', 0, 80]]],
  [{ name: 'Bayview Cosmetic Dentistry', email: 'nina.hart@bayviewcosmetic.example' },
    { first: 'Nina', last: 'Hart', title: 'Practice owner' }, [['1037', 1560, 3]]],
  [{ name: 'Northgate Family Dental', email: 'ops@northgatefamily.example' }, null, [['1024', 2890, 52]]],
  [{ name: 'Silverline Dental Studio', email: 'tom@silverlinestudio.example' },
    { first: 'Tom', last: 'Becker', title: 'Owner' }, [['1004', 450, 118]]],
]

// Contacts in HubSpot with no QuickBooks customer (prospects).
const PROSPECTS = [
  { first: 'Elena', last: 'Rossi', email: 'elena@coastaldental.example', company: 'Coastal Dental Partners', title: 'COO' },
  { first: 'Marcus', last: 'Lee', email: 'marcus.lee@northgatefamily-dds.example', company: 'Northgate Family Dental', title: 'Dentist' },
]

const LEGAL_SUFFIX = ['PLLC', 'LLC', 'PC', 'Inc.', 'DDS PC']

export function northwindSeed({ today }) {
  const customers = []
  const invoices = []
  const contacts = []
  const notes = []
  let noteId = 9000
  let contactId = 501

  BOOK.forEach(([customer, contact, list], index) => {
    const id = String(index + 1)
    customers.push({
      Id: id,
      DisplayName: customer.name,
      // The legal name on the books, as QuickBooks keeps it next to the display name.
      CompanyName: `${customer.name.replace(/ (Downtown|Eastside)$/, '')} ${LEGAL_SUFFIX[index % LEGAL_SUFFIX.length]}`,
      ...(customer.email ? { PrimaryEmailAddr: { Address: customer.email } } : {}),
      ...(customer.phone ? { PrimaryPhone: { FreeFormNumber: customer.phone } } : {}),
    })
    for (const [number, amount, late] of list) {
      invoices.push({
        Id: String(100 + Number(number) - 1000),
        DocNumber: number,
        TxnDate: shift(today, -late - 30),
        DueDate: shift(today, -late),
        TotalAmt: amount || 640,
        Balance: amount,
        CurrencyRef: { value: 'USD', name: 'United States Dollar' },
        CustomerRef: { value: id, name: customer.name },
      })
    }
    if (contact) {
      contacts.push({
        id: String(contactId++),
        properties: {
          email: contact.email || customer.email,
          firstname: contact.first,
          lastname: contact.last,
          company: customer.name,
          jobtitle: contact.title,
          phone: customer.phone || null,
        },
      })
    }
  })
  for (const p of PROSPECTS) {
    contacts.push({ id: String(contactId++), properties: { email: p.email, firstname: p.first, lastname: p.last, company: p.company, jobtitle: p.title } })
  }

  // Notes: a call log on most contacts, and earlier reminders on two of them.
  const addNote = (contact, body, daysAgo) => {
    notes.push({
      id: String(noteId++),
      properties: { hs_note_body: body, hs_timestamp: `${shift(today, -daysAgo)}T15:30:00.000Z` },
      associations: { contacts: { results: [{ id: contact.id, type: 'note_to_contact' }] } },
    })
  }
  const byEmail = (email) => contacts.find((c) => c.properties.email === email)
  for (const contact of contacts) addNote(contact, `<p>Call with ${contact.properties.firstname}: reordered impression trays and gloves.</p>`, 60)
  const summit = byEmail('billing@summitsmiles.example')
  addNote(summit, 'Payment reminder sent on ' + fmt(shift(today, -40)) + ' for invoice #1009 (5120.00)', 40)
  addNote(summit, '<div>Priya says the invoice is with their finance team.</div>', 30)
  addNote(summit, 'Payment reminder sent on ' + fmt(shift(today, -12)) + ' for invoice #1009 (5120.00)', 12)
  const pinecrest = byEmail('dr.okafor@pinecrestimplants.example')
  addNote(pinecrest, 'Payment reminder sent on ' + fmt(shift(today, -20)) + ' for invoice #1018 (4050.00)', 20)

  return [
    {
      id: HUBSPOT_ACCOUNT_ID,
      tenant_id: TENANT_ID,
      status: 'active',
      integration: { name: 'hubspot', label: 'HubSpot' },
      scopes: ['crm.objects.contacts.read', 'crm.objects.contacts.write'],
      proxy: [
        { resource: 'contacts', methods: ['list', 'get', 'create'] },
        { resource: 'notes', methods: ['list', 'get', 'create'] },
      ],
      data: { contacts, notes },
    },
    {
      id: QUICKBOOKS_ACCOUNT_ID,
      tenant_id: TENANT_ID,
      status: 'active',
      integration: { name: 'quickbooks', label: 'QuickBooks' },
      proxy: [
        { resource: 'invoices', methods: ['list', 'get'] },
        { resource: 'customers', methods: ['list', 'get'] },
      ],
      data: { customers, invoices },
    },
  ]
}

function fmt(date) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${date}T00:00:00Z`))
}
