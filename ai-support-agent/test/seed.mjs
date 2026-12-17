// Made-up sample data: the support team of "Tallybook", an invoicing app.
// Zendesk holds 24 Help Center articles and 54 open tickets (plus pending,
// on-hold and many solved ones, oldest first, as Zendesk lists them).
// Intercom holds 16 articles and 30 open conversations (plus many closed).
// A few customers are angry, and a few ask what no article answers.
// Every name and address is invented.
export const TENANT_ID = 'support-team'

const DAY = 86_400_000
const MIN = 60_000

// [title, what the article says, questions customers ask about it]
const ZENDESK_TOPICS = [
  ['Reset your password', 'Open the sign-in page and click Forgot password. Enter your email, and we send a reset link that works for one hour. Click the link and choose a new password of at least 12 characters.', ['I forgot my password and cannot sign in', 'The password reset link has expired', 'How do I change my password?']],
  ['Turn on two-factor sign-in', 'Go to Settings, then Security, and click Turn on two-factor sign-in. Scan the code with an authenticator app and enter the six-digit code. Keep the backup codes somewhere safe.', ['How do I turn on two-factor sign-in?', 'I lost my phone with the authenticator app']],
  ['Invite a teammate', 'Go to Settings, then Team, and click Invite teammate. Enter their email and choose a role: Admin, Accountant or Viewer. The invitation link works for seven days.', ['How do I invite a teammate to my account?', 'My teammate never got the invitation email']],
  ['Remove a teammate', 'Go to Settings, then Team, open the teammate and click Remove. They lose access at once. Invoices they made stay in your account.', ['How do I remove a teammate who left the company?']],
  ['Change your plan', 'Go to Settings, then Billing, and click Change plan. An upgrade starts at once and you pay the difference for the rest of the month. A downgrade starts on your next billing date.', ['How do I upgrade my plan?', 'Can I move to a cheaper plan next month?']],
  ['Cancel your subscription', 'Go to Settings, then Billing, and click Cancel subscription. Your account stays open until the end of the period you paid for. You can export your data before it closes.', ['How do I cancel my subscription?', 'I want to cancel and stop being charged']],
  ['Download an invoice for your subscription', 'Go to Settings, then Billing, and open Billing history. Click Download next to any month to get the invoice as a PDF.', ['Where can I download the invoice for my subscription?', 'I need a PDF invoice of my Tallybook payment for my accountant']],
  ['Update the card on file', 'Go to Settings, then Billing, and click Update card. The new card is used from the next payment. If a payment failed, we try the new card within one hour.', ['My card expired, how do I update it?', 'My payment failed and I want to use another card']],
  ['Refund policy', 'We refund the last payment in full when you ask within 14 days of being charged. Write to us with the email on your account. Refunds reach your card in five to ten working days.', ['Can I get a refund for this month?', 'I was charged after I cancelled and want a refund']],
  ['Export your data to CSV', 'Go to Settings, then Data, and click Export. Choose invoices, customers or payments, and we email you a CSV file within a few minutes.', ['How do I export all my invoices to CSV?', 'I need my customer list as a spreadsheet']],
  ['Import customers from a spreadsheet', 'Go to Customers and click Import. Upload a CSV file with a name and an email column. We show a preview before anything is saved.', ['Can I import my customers from Excel?', 'The customer import fails on my CSV file']],
  ['Connect your bank account', 'Go to Settings, then Bank, and click Connect bank. Pick your bank and sign in there. Payments are matched to invoices every night.', ['How do I connect my bank account?', 'My bank payments are not matched to invoices']],
  ['Send a recurring invoice', 'Open an invoice and click Make recurring. Choose how often to send it and when to stop. Each copy is sent on the morning of its date.', ['How do I send the same invoice every month?', 'My recurring invoice did not go out this month']],
  ['Add your logo to invoices', 'Go to Settings, then Branding, and upload a PNG or JPG logo up to 2 MB. It shows at the top of every new invoice and quote.', ['How do I put my logo on invoices?', 'My logo looks blurry on the invoice']],
  ['Set your tax rate', 'Go to Settings, then Taxes, and click Add tax rate. Give it a name and a percentage. Choose a default rate for new invoice lines.', ['How do I add VAT to my invoices?', 'The tax on my invoice is calculated wrong']],
  ['Accept card payments', 'Go to Settings, then Payments, and connect a card processor. Each invoice then shows a Pay now button. Fees are set by the processor.', ['Can my customers pay invoices by card?', 'The Pay now button is missing on my invoices']],
  ['Payment reminders', 'Go to Settings, then Reminders, and choose when to remind customers: before, on or after the due date. Each reminder is an email with a link to the invoice.', ['Can Tallybook remind customers who have not paid?', 'Reminders are going out too often']],
  ['Change the invoice currency', 'Open the customer and choose their currency. New invoices for that customer use it. An invoice already sent keeps its currency.', ['How do I send an invoice in euros?', 'Can I change the currency of an invoice I already sent?']],
  ['Use the mobile app', 'Download Tallybook from the App Store or Google Play and sign in with your usual email. You can send invoices and see payments on the go.', ['Is there a mobile app?', 'The mobile app keeps signing me out']],
  ['Sync with your accounting software', 'Go to Settings, then Integrations, and connect your accounting software. Invoices and payments sync every hour.', ['Does Tallybook sync with my accounting software?', 'My invoices stopped syncing to accounting']],
  ['Change your email address', 'Go to Settings, then Profile, and enter your new email. We send a link to the new address; the change is made when you click it.', ['How do I change the email I sign in with?']],
  ['Delete your account', 'Go to Settings, then Data, and click Delete account. We delete your data within 30 days. This cannot be undone, so export your data first.', ['How do I delete my account and all my data?']],
  ['Account locked after too many sign-in attempts', 'After ten wrong passwords in a row, we lock the account for 30 minutes. Wait, then sign in again or reset your password.', ['My account is locked and I cannot sign in', 'It says too many sign-in attempts']],
  ['Set up single sign-on', 'Single sign-on is on the Business plan. Go to Settings, then Security, and click Set up single sign-on. Enter your identity provider\'s details.', ['Do you support single sign-on with our identity provider?']],
]

const INTERCOM_TOPICS = [
  ['Create an API key', 'Go to Settings, then Developers, and click Create API key. Copy it at once: we show it only one time. Send it in the Authorization header.', ['How do I get an API key?', 'My API key stopped working']],
  ['Set up webhooks', 'Go to Settings, then Developers, and click Add webhook. Enter your URL and pick the events. We sign every call so you can check it came from us.', ['How do I set up webhooks?', 'Webhooks are not arriving on my server']],
  ['Add late fees', 'Open Settings, then Invoices, and turn on Late fees. Choose a fixed amount or a percentage, and how many days after the due date it applies.', ['Can I charge late fees on unpaid invoices?']],
  ['Record a partial payment', 'Open the invoice and click Record payment. Enter the amount paid. The invoice shows as partly paid until the rest arrives.', ['A customer paid only half of the invoice, how do I record it?']],
  ['Issue a credit note', 'Open the invoice and click Credit note. Choose the lines and amounts to credit. The credit note is sent to the customer and lowers what they owe.', ['How do I give a customer a credit note?']],
  ['Send a quote', 'Go to Quotes and click New quote. When the customer accepts it, turn it into an invoice with one click.', ['Can I send a quote before the invoice?', 'How does a customer accept a quote?']],
  ['Track expenses', 'Go to Expenses and click Add expense, or forward a receipt to your Tallybook email address. Expenses can be added to an invoice.', ['Can I track expenses and receipts?']],
  ['Track time', 'Start the timer on a project, or add hours by hand. When you invoice, choose the hours to bill.', ['How do I bill the hours I worked?', 'The time tracking timer stopped by itself']],
  ['Use the customer portal', 'Each customer gets a portal link that shows all their invoices and quotes. They can pay and download PDFs there without an account.', ['Can customers see all their invoices in one place?']],
  ['Fix email delivery problems', 'If customers don\'t get your invoices, ask them to check spam, and add your domain on Settings, then Email, so mail is sent from your own address.', ['My customers are not receiving my invoices by email', 'Invoices land in spam']],
  ['Custom invoice numbers', 'Go to Settings, then Invoices, and set the prefix and the next number. Numbers then count up from there.', ['How do I change the invoice numbering?']],
  ['Run several businesses in one account', 'Click your business name at the top and choose Add business. Each business has its own customers, invoices and settings.', ['Can I manage two businesses with one login?']],
  ['How we keep your data safe', 'Your data is encrypted in transit and at rest, and backed up every day. Only you and the teammates you invite can see it.', ['Is my data secure with Tallybook?', 'Where is my data stored?']],
  ['Supported browsers', 'Tallybook works in the latest two versions of Chrome, Firefox, Safari and Edge. Turn off browser extensions if a page looks broken.', ['The invoice editor looks broken in my browser']],
  ['Keyboard shortcuts', 'Press question mark on any page to see the shortcuts. N makes a new invoice, S saves, and slash opens search.', ['Are there keyboard shortcuts?']],
  ['Status page and outages', 'See the status page for outages and planned work. Subscribe there to get an email when something is wrong.', ['Is Tallybook down right now?', 'The app is very slow today']],
]

// Questions no article answers.
const UNANSWERED = ['Do you have a partner program for agencies?', 'Can we sponsor your user conference next spring?', 'Will you build an integration with our warehouse robot?']

const ANGRY = [
  'This is the THIRD TIME I am writing about this. Unacceptable. ',
  'I am furious. This is ridiculous and I will cancel my account if nobody answers today. ',
  'Worst support ever. Still broken after a week. ',
]

const FIRST = ['Maya', 'Liam', 'Sofia', 'Noah', 'Aisha', 'Lucas', 'Emma', 'Omar', 'Hana', 'Diego', 'Priya', 'Jonas', 'Chloe', 'Kenji', 'Zara', 'Mateo', 'Ines', 'Theo', 'Amara', 'Felix']
const LAST = ['Okafor', 'Lindqvist', 'Rossi', 'Haddad', 'Novak', 'Tanaka', 'Silva', 'Brennan', 'Moreau', 'Kowalski', 'Mensah', 'Varga']
const personAt = (i) => {
  const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`
  return { name, email: `${name.toLowerCase().replace(/\s+/g, '.')}${i}@example.com` }
}

const html = (text) => text.split('\n\n').map((p) => `<p>${p}</p>`).join('')
const articleHtml = (summary) => {
  const sentences = summary.split(/(?<=\.)\s+/)
  return `<p>${sentences[0]}</p><ol>${sentences.slice(1).map((s) => `<li>${s}</li>`).join('')}</ol>`
}

export function zendeskData({ now, open = 54, solved = 250, articles = true } = {}) {
  const agent = { id: 1, name: 'Robin Support', email: 'robin@tallybook.example' }
  const users = [agent]
  const tickets = []
  const comments = {}
  let nextId = 1000
  let commentId = 50_000
  const add = ({ status, subject, body, at, follow }) => {
    const id = nextId++
    const requester = personAt(id)
    const requesterId = 10_000 + id
    users.push({ id: requesterId, ...requester })
    const created = new Date(at - 2 * DAY).toISOString()
    tickets.push({ id, subject, raw_subject: subject, description: body, status, requester_id: requesterId, created_at: created, updated_at: new Date(at).toISOString(), via: { channel: 'email' } })
    comments[id] = [{ id: commentId++, author_id: requesterId, body, plain_body: body, html_body: html(body), public: true, created_at: created }]
    if (follow) {
      comments[id].push({ id: commentId++, author_id: agent.id, body: 'Thanks, we are looking into it.', plain_body: 'Thanks, we are looking into it.', html_body: '<p>Thanks, we are looking into it.</p>', public: true, created_at: new Date(at - DAY).toISOString() })
      // An internal note: the customer never sees it.
      comments[id].push({ id: commentId++, author_id: agent.id, body: 'Checked their account: nothing odd.', plain_body: 'Checked their account: nothing odd.', html_body: '<p>Checked their account: nothing odd.</p>', public: false, created_at: new Date(at - DAY + MIN).toISOString() })
      comments[id].push({ id: commentId++, author_id: requesterId, body: follow, plain_body: follow, html_body: html(follow), public: true, created_at: new Date(at).toISOString() })
    }
  }
  // Solved and closed tickets first, months old: Zendesk lists oldest first.
  for (let i = 0; i < solved; i++) {
    const [, , asks] = ZENDESK_TOPICS[i % ZENDESK_TOPICS.length]
    add({ status: i % 5 === 0 ? 'closed' : 'solved', subject: asks[0], body: `${asks[0]}. Thanks!`, at: now - 200 * DAY + i * 6 * 60 * MIN })
  }
  for (let i = 0; i < 6; i++) add({ status: i < 4 ? 'pending' : 'hold', subject: ZENDESK_TOPICS[i][2][0], body: `${ZENDESK_TOPICS[i][2][0]}?`, at: now - 3 * DAY - i * MIN })
  for (let i = 0; i < open; i++) {
    const at = now - (open - i) * 37 * MIN
    if (i % 18 === 7) {
      const q = UNANSWERED[Math.floor(i / 18) % UNANSWERED.length]
      add({ status: 'open', subject: q, body: `Hello,\n\n${q} Please let me know.`, at })
      continue
    }
    const [title, , asks] = ZENDESK_TOPICS[i % ZENDESK_TOPICS.length]
    const ask = asks[i % asks.length]
    const angry = i % 17 === 3 ? ANGRY[i % ANGRY.length] : ''
    add({
      status: i % 4 === 0 ? 'new' : 'open',
      subject: ask,
      body: `Hi,\n\n${angry}${ask}. I looked for "${title.toLowerCase()}" but could not work it out.\n\nThanks`,
      at,
      follow: i % 6 === 1 ? 'Any news on this? I still need help.' : null,
    })
  }
  const helpCenter = articles
    ? ZENDESK_TOPICS.map(([title, summary], i) => ({
        id: 360_000 + i,
        title,
        body: articleHtml(summary),
        html_url: `https://tallybook.zendesk.example/hc/en-us/articles/${360_000 + i}`,
        draft: false,
        locale: 'en-us',
      }))
    : []
  // A draft article: never used for an answer.
  if (articles) helpCenter.push({ id: 369_999, title: 'Unpublished: new pricing', body: '<p>Prices go up next year.</p>', html_url: 'https://tallybook.zendesk.example/hc/en-us/articles/369999', draft: true, locale: 'en-us' })
  return { tickets, comments, users, articles: helpCenter }
}

const unix = (ms) => Math.floor(ms / 1000)

export function intercomData({ now, open = 30, closed = 150, articles = true } = {}) {
  const admin = { type: 'admin', id: '7001', name: 'Sam Helper', email: 'sam@tallybook.example' }
  const conversations = []
  let nextId = 800
  let partId = 90_000
  const add = ({ state, body, at, parts = [] }) => {
    const id = String(nextId++)
    const who = personAt(id * 3)
    const author = { type: 'user', id: `u${id}`, name: who.name, email: who.email }
    conversations.push({
      type: 'conversation',
      id,
      title: null,
      state,
      open: state === 'open',
      created_at: unix(at - DAY),
      updated_at: unix(at),
      source: { type: 'conversation', id: `s${id}`, delivered_as: 'customer_initiated', subject: '', body, author },
      conversation_parts: {
        type: 'conversation_part.list',
        conversation_parts: parts.map((p) => ({ type: 'conversation_part', id: String(partId++), part_type: p.type || 'comment', body: p.body, created_at: unix(p.at), author: p.admin ? admin : author })),
        total_count: parts.length,
      },
    })
  }
  for (let i = 0; i < closed; i++) {
    const [, , asks] = INTERCOM_TOPICS[i % INTERCOM_TOPICS.length]
    add({ state: 'closed', body: `<p>${asks[0]}</p>`, at: now - 150 * DAY + i * 8 * 60 * MIN })
  }
  for (let i = 0; i < open; i++) {
    const at = now - (open - i) * 53 * MIN
    if (i === 0) {
      // What a customer wrote can hold HTML. It shows as text, and never runs.
      add({
        state: 'open',
        body: '<p>My invoice total shows &lt;img src=x onerror=alert(1)&gt; instead of a number <script>alert("hi")</script><img src=x onerror="alert(2)"></p><p>Is the invoice numbering broken?</p>',
        at,
      })
      continue
    }
    if (i % 14 === 9) {
      add({ state: 'open', body: `<p>${UNANSWERED[i % UNANSWERED.length]}</p>`, at })
      continue
    }
    const [title, , asks] = INTERCOM_TOPICS[i % INTERCOM_TOPICS.length]
    const ask = asks[i % asks.length]
    const angry = i % 11 === 5 ? ANGRY[i % ANGRY.length] : ''
    const parts = i % 5 === 2 ? [{ admin: true, type: 'note', body: '<p>Checked their account: nothing odd.</p>', at: at - 30 * MIN }, { body: '<p>Hello? Still waiting.</p>', at }] : []
    add({ state: 'open', body: `<p>${angry}${ask}</p><p>I read about ${title.toLowerCase()} but I am stuck.</p>`, at, parts })
  }
  const helpCenter = articles
    ? INTERCOM_TOPICS.map(([title, summary], i) => ({
        type: 'article',
        id: String(5_000 + i),
        title,
        body: articleHtml(summary),
        url: `https://help.tallybook.example/en/articles/${5_000 + i}`,
        state: 'published',
      }))
    : []
  if (articles) helpCenter.push({ type: 'article', id: '5999', title: 'Draft: roadmap', body: '<p>Secret plans.</p>', url: 'https://help.tallybook.example/en/articles/5999', state: 'draft' })
  return { admin, conversations, articles: helpCenter }
}

export function seedAccounts({ now = Date.now(), only, zendesk = {}, intercom = {} } = {}) {
  const accounts = [
    { id: 'acct-zendesk', tenant_id: TENANT_ID, status: 'active', integration: { name: 'zendesk', label: 'Zendesk' }, data: zendeskData({ now, ...zendesk }) },
    { id: 'acct-intercom', tenant_id: TENANT_ID, status: 'active', integration: { name: 'intercom', label: 'Intercom' }, data: intercomData({ now, ...intercom }) },
  ]
  return only ? accounts.filter((a) => only.includes(a.integration.name)) : accounts
}
