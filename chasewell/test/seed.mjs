// Sample data for Northwind Dental, a dental lab and supply company. It makes
// crowns, bridges and clear aligners and sells clinical supplies to dental
// clinics, and bills each clinic in QuickBooks. The customers who owe it money
// are those clinics. Dates are relative to `today`, so the demo always has
// invoices in every ageing bucket. All emails use the reserved .example domain.

export const TENANT_ID = 'northwind-dental'
export const HUBSPOT_ACCOUNT_ID = '1ba1f401-7183-47c5-9e39-e8e257e3c795'
export const QUICKBOOKS_ACCOUNT_ID = '2ca2f402-8294-48d6-af4a-f9f368f4d896'

const DAY = 86_400_000
const shift = (today, days) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

// [QuickBooks customer, HubSpot contact or null, invoices as [number, amount, days overdue (negative: due in), paid days ago]]
// A paid invoice has the amount as its total, a balance of 0, and its last
// update on the day it was paid, so the Overview's trend has a past to show.
const BOOK = [
  [{ name: 'Brightside Family Dentistry', email: 'maya.patel@brightsidedental.example', phone: '(503) 555-0142' },
    { first: 'Maya', last: 'Patel', title: 'Practice owner' }, [['1015', 954.75, 72], ['1031', 1240, 18], ['1005', 1150, 20, 5]]],
  [{ name: 'Cedar Grove Orthodontics', email: 'LUCAS.MOREAU@CedarGroveOrtho.example', phone: '(503) 555-0187' },
    { first: 'Lucas', last: 'Moreau', title: 'Office manager', email: 'lucas.moreau@cedargroveortho.example' }, [['1022', 3480, 45], ['1003', 1600, 35, 22]]],
  [{ name: 'Lakeview Pediatric Dental', email: 'anna.kowalski@lakeviewkids.example' },
    { first: 'Anna', last: 'Kowalski', title: 'Practice manager' }, [['1027', 610.2, 24], ['1040', 1890, -12]]],
  [{ name: 'Summit Smiles Dental Group', email: 'billing@summitsmiles.example', phone: '(206) 555-0119' },
    { first: 'Priya', last: 'Raman', title: 'Accounts payable lead' }, [['1009', 5120, 96], ['1001', 2400, 50, 8]]],
  [{ name: 'Harbor Smiles Downtown', email: 'accounts@harborsmiles.example' }, null, [['1026', 1310, 28]]],
  [{ name: 'Harbor Smiles Eastside', email: 'Accounts@HarborSmiles.example' }, null, [['1030', 845.5, 15]]],
  [{ name: 'Oakridge Endodontics', email: 'james.whitfield@oakridgeendo.example' },
    { first: 'James', last: 'Whitfield', title: 'Endodontist' }, [['1035', 780, 9], ['1008', 900, 55, 38]]],
  [{ name: 'Riverside Dental Care' }, null, [['1029', 1325.5, 33]]],
  [{ name: 'Willow Creek Dental', email: 'hello@willowcreekdental.example' },
    { first: 'Sofia', last: 'Alvarez', title: 'Office manager' }, [['1038', 2215, -20]]],
  [{ name: 'Pinecrest Implant Center', email: 'dr.okafor@pinecrestimplants.example', phone: '(971) 555-0164' },
    { first: 'Chidi', last: 'Okafor', title: 'Lead surgeon' }, [['1018', 4050, 64], ['1033', 925, 22], ['1002', 1850, 40, 15]]],
  [{ name: 'Maple Street Dentistry', email: 'frontdesk@maplestreetdds.example' },
    { first: 'Grace', last: 'Lindqvist', title: 'Front desk' }, [['1012', 640, 80, 85]]],
  [{ name: 'Bayview Cosmetic Dentistry', email: 'nina.hart@bayviewcosmetic.example' },
    { first: 'Nina', last: 'Hart', title: 'Practice owner' }, [['1037', 1560, 3], ['1006', 980, 30, 26]]],
  [{ name: 'Northgate Family Dental', email: 'ops@northgatefamily.example' }, null, [['1024', 2890, 52], ['1007', 1400, 70, 45]]],
  [{ name: 'Silverline Dental Studio', email: 'tom@silverlinestudio.example' },
    { first: 'Tom', last: 'Becker', title: 'Owner' }, [['1004', 450, 118]]],
]

// Contacts in HubSpot with no QuickBooks customer (prospects).
const PROSPECTS = [
  { first: 'Elena', last: 'Rossi', email: 'elena@coastaldental.example', company: 'Coastal Dental Partners', title: 'COO' },
  { first: 'Marcus', last: 'Lee', email: 'marcus.lee@northgatefamily-dds.example', company: 'Northgate Family Dental', title: 'Dentist' },
]

const LEGAL_SUFFIX = ['PLLC', 'LLC', 'PC', 'Inc.', 'DDS PC']

// What each invoice was for, as QuickBooks invoice lines: [DetailType, text].
// Most are items sold; a few are bundles (GroupLineDetail) or text lines
// (DescriptionOnly), as Intuit's Invoice reference allows.
const SALE = 'SalesItemLineDetail'
const INVOICE_LINES = {
  1004: [[SALE, 'Bite registration material'], [SALE, 'Shade guide']],
  1009: [[SALE, 'Zirconia crowns (6 units)'], [SALE, 'Implant abutments (2)'], [SALE, 'Rush fee']],
  1012: [[SALE, 'Night guards (4)']],
  1015: [[SALE, 'Zirconia crown (1 unit)'], [SALE, 'Impression trays']],
  1018: [['GroupLineDetail', 'Full-arch implant bridge']],
  1022: [[SALE, 'Clear aligner cases (3)']],
  1024: [[SALE, 'Porcelain veneers (8 units)']],
  1026: [[SALE, 'Nitrile gloves and masks']],
  1027: [[SALE, 'Pediatric crowns (10)']],
  1029: [[SALE, 'Emax crowns (2 units)'], ['DescriptionOnly', 'Remake at no charge for one unit']],
  1030: [[SALE, 'Sterilisation pouches']],
  1031: [[SALE, 'Clear aligner case'], [SALE, 'Retainers (2)']],
  1033: [[SALE, 'Surgical guides (2)']],
  1035: [[SALE, 'Endo files and gutta-percha']],
  1037: [[SALE, 'Porcelain veneers (2 units)']],
  1038: [[SALE, 'Clear aligner cases (2)'], [SALE, 'Whitening trays']],
  1040: [[SALE, 'Space maintainers (6)']],
}

// QuickBooks Line objects for an invoice: the lines above, each item's
// amount a share of the total, then the subtotal line QuickBooks adds.
function invoiceLines(number, total) {
  const spec = INVOICE_LINES[number] || [[SALE, 'Clinical supplies']]
  const sold = spec.filter(([type]) => type !== 'DescriptionOnly').length
  const share = Math.round((total / sold) * 100) / 100
  let left = total
  let n = 0
  const lines = spec.map(([type, text], index) => {
    const line = { Id: String(index + 1), LineNum: index + 1, DetailType: type }
    if (type === 'DescriptionOnly') return { ...line, Description: text, DescriptionLineDetail: {} }
    const amount = ++n === sold ? Math.round(left * 100) / 100 : share
    left -= amount
    if (type === 'GroupLineDetail') {
      return {
        ...line,
        Amount: amount,
        GroupLineDetail: {
          GroupItemRef: { value: '40', name: text },
          Quantity: 1,
          Line: [
            { Id: `${index + 1}.1`, DetailType: SALE, Amount: amount, Description: 'Titanium implant bar', SalesItemLineDetail: { ItemRef: { value: '41', name: 'Implant bar' } } },
          ],
        },
      }
    }
    return { ...line, Amount: amount, Description: text, SalesItemLineDetail: { ItemRef: { value: String(10 + index), name: text.replace(/ \(.*\)$/, '') }, Qty: 1 } }
  })
  return [...lines, { Amount: total, DetailType: 'SubTotalLineDetail', SubTotalLineDetail: {} }]
}

// Opt-in currencies for the multicurrency tests and screenshots: customer
// name -> { currency, rate, scale }. As QuickBooks does in a company with
// multicurrency on, every invoice carries ExchangeRate (home-currency units
// for one unit of its currency; 1 for the home currency) and, for a foreign
// one, HomeTotalAmt and HomeBalance in the home currency. `rate: null` leaves
// the rate and home amounts out. `scale` multiplies the book's amounts (yen).
export const MULTI_CURRENCY = {
  'Cedar Grove Orthodontics': { currency: 'EUR', rate: 1.08 },
  'Silverline Dental Studio': { currency: 'JPY', rate: 0.0067, scale: 150 },
  'Bayview Cosmetic Dentistry': { currency: 'EUR', rate: 1.08 },
}

const CURRENCY_NAME = { USD: 'United States Dollar', EUR: 'Euro', JPY: 'Japanese Yen', GBP: 'British Pound Sterling', KWD: 'Kuwaiti Dinar' }
const round2 = (n) => Math.round(n * 100) / 100

// `currencies`: true for MULTI_CURRENCY, or a map as above. `homeCurrency`
// is the business's own currency (USD unless given).
export function northwindSeed({ today, currencies, homeCurrency = 'USD' }) {
  const foreign = currencies === true ? MULTI_CURRENCY : currencies || null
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
    const money = foreign?.[customer.name] || null
    for (const [number, bookAmount, late, paidDaysAgo] of list) {
      const paid = paidDaysAgo !== undefined
      const currency = money?.currency || homeCurrency
      const amount = money?.scale ? Math.round(bookAmount * money.scale) : bookAmount
      const rated = !foreign ? {} : !money ? { ExchangeRate: 1 } : money.rate == null ? {} : {
        ExchangeRate: money.rate,
        HomeTotalAmt: round2(amount * money.rate),
        HomeBalance: paid ? 0 : round2(amount * money.rate),
      }
      invoices.push({
        Id: String(100 + Number(number) - 1000),
        DocNumber: number,
        TxnDate: shift(today, -late - 30),
        DueDate: shift(today, -late),
        TotalAmt: amount,
        Balance: paid ? 0 : amount,
        MetaData: {
          CreateTime: `${shift(today, -late - 30)}T09:00:00-08:00`,
          LastUpdatedTime: `${shift(today, paid ? -paidDaysAgo : -late - 30)}T09:00:00-08:00`,
        },
        CurrencyRef: { value: currency, name: CURRENCY_NAME[currency] || currency },
        ...rated,
        CustomerRef: { value: id, name: customer.name },
        Line: invoiceLines(number, amount),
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
        { resource: 'notes-batch-read', methods: ['create'] },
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
