// Made-up sample data for `npm run demo` and the tests: Northwind's product
// team getting "Atlas 2.0" ready to launch. Slack (#launch, #eng, #design,
// with a dozen threads), Jira (project ATLAS, 50 issues), Linear (team ATL,
// the same issues) and Google Drive (30 docs, among them "Pricing 2027").
// Every name and number is invented. Times are relative to `now`.

export const TENANT_ID = 'product-team'
export const BOT_USER_ID = 'U0TEAMMATE'

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

export const tsOf = (ms, n = 0) => `${Math.floor(ms / 1000)}.${String(n).padStart(6, '0')}`

export const USERS = {
  U0TEAMMATE: 'teammate',
  U01PRIYA: 'Priya Shah',
  U02MARCO: 'Marco Rossi',
  U03AISHA: 'Aisha Bello',
  U04TOM: 'Tom Becker',
  U05LENA: 'Lena Park',
  U06DEV: 'Dev Iyer',
}

export const CHANNELS = [
  { id: 'C01LAUNCH', name: 'launch', member: true },
  { id: 'C02ENG', name: 'eng', member: true },
  { id: 'C03DESIGN', name: 'design', member: true },
  { id: 'C04RANDOM', name: 'random', member: false },
]

// [channel, hours ago, user, text, replies: [minutes after, user, text]]
const THREADS = [
  ['C01LAUNCH', 2, 'U05LENA', 'Checkout fails with a saved card on Safari 18: the Pay button spins and then shows "Something went wrong". Seen on 3 of 5 tries on staging.', [
    [4, 'U02MARCO', 'I can reproduce it. The card token comes back empty when the page was opened from the order email.'],
    [9, 'U04TOM', 'That blocks the launch. Who can take it today?'],
    [15, 'U02MARCO', 'I will, after standup. Probably the new payment sheet: it loads the saved card before the session cookie is set.'],
    [22, 'U05LENA', 'Steps: 1) open the order email link in Safari 18, 2) choose the saved Visa, 3) press Pay. Expected: paid. Actual: spinner, then the error.'],
  ]],
  ['C01LAUNCH', 5, 'U01PRIYA', 'Launch date check: we are still on Tuesday 12 January for Atlas 2.0. Anything that could move it, post here.', [
    [10, 'U04TOM', 'Two blockers open in Jira: the Safari checkout bug and the migration of old invoices. Both have owners.'],
    [32, 'U03AISHA', 'Onboarding screens are final. The pricing page waits for the numbers in the pricing doc.'],
    [50, 'U01PRIYA', 'Thanks. I will ask finance to sign off the pricing doc this week.'],
  ]],
  ['C01LAUNCH', 26, 'U01PRIYA', 'Draft launch post is in Drive ("Atlas 2.0 launch post"). Comments by Friday please.', [
    [45, 'U03AISHA', 'Left comments on the screenshots. The hero image is the old dashboard.'],
  ]],
  ['C01LAUNCH', 50, 'U04TOM', 'Release train: code freeze is Thursday 7 January, 18:00 CET. Only blocker fixes after that.', []],
  ['C02ENG', 3, 'U06DEV', 'The invoice migration script times out after 40,000 rows in staging. Splitting it into batches of 5,000.', [
    [12, 'U04TOM', 'Good. Please add a dry run that prints the counts first.'],
    [40, 'U06DEV', 'Dry run added. 182,431 invoices to move, 214 with no customer: those need a decision.'],
  ]],
  ['C02ENG', 20, 'U02MARCO', 'Search is slow on accounts with more than 10,000 projects: p95 is 3.2 s. The index on project.updated_at is missing in production.', [
    [30, 'U04TOM', 'Make a ticket, not a launch blocker. We can add the index after the launch.'],
  ]],
  ['C02ENG', 44, 'U05LENA', 'Regression run for 2.0 is green apart from the two known blockers. Report is in Drive ("QA report 2.0 RC1").', [
    [20, 'U01PRIYA', 'Great news, thank you Lena.'],
  ]],
  ['C02ENG', 70, 'U04TOM', 'Reminder: feature flags for 2.0 go on for 10% of accounts on launch day, 100% a week later.', []],
  ['C03DESIGN', 6, 'U03AISHA', 'New empty states for Projects and Reports are in Figma. They replace the grey boxes.', [
    [25, 'U01PRIYA', 'Love them. Can the Reports one link to the import guide?'],
    [31, 'U03AISHA', 'Yes, adding the link.'],
  ]],
  ['C03DESIGN', 30, 'U03AISHA', 'Dark mode contrast check: the secondary buttons fail on the billing page (2.9:1). Fix is in the design tokens.', [
    [60, 'U02MARCO', 'I can ship the token change with the next build.'],
  ]],
  ['C03DESIGN', 96, 'U01PRIYA', 'Which screenshot do we use for the launch post? Options are in the launch post doc.', [
    [90, 'U03AISHA', 'Option B: the new dashboard with the Reports panel open.'],
  ]],
  // First message ten days ago: older than the listener's 7-day window.
  ['C01LAUNCH', 240, 'U04TOM', 'Kick-off for Atlas 2.0: scope, owners and dates are in the "Atlas 2.0 launch plan" doc.', [
    [30, 'U01PRIYA', 'Thanks Tom. I added the launch checklist.'],
  ]],
]

export function seedSlack({ now }) {
  const messages = {}
  for (const c of CHANNELS) messages[c.id] = []
  let n = 1
  for (const [channel, hoursAgo, user, text, replies] of THREADS) {
    const at = now - hoursAgo * HOUR
    const ts = tsOf(at, n++)
    messages[channel].push({ ts, user, text, type: 'message' })
    for (const [minutes, replyUser, replyText] of replies) {
      messages[channel].push({ ts: tsOf(at + minutes * MINUTE, n++), user: replyUser, text: replyText, type: 'message', thread_ts: ts })
    }
  }
  return { channels: CHANNELS.map((c) => ({ ...c })), users: { ...USERS }, messages, botUserId: BOT_USER_ID }
}

// [title, type, status, priority, assignee, labels]
const BLOCKERS = [
  ['Checkout fails with a saved card on Safari 18', 'Bug', 'In Progress', 'Highest', 'Marco Rossi', ['blocker', 'launch']],
  ['Old invoices are not migrated to the new billing tables', 'Task', 'In Progress', 'Highest', 'Dev Iyer', ['blocker', 'launch']],
  ['Pricing page needs the 2027 prices signed off by finance', 'Task', 'To Do', 'High', 'Priya Shah', ['blocker', 'launch']],
  ['Password reset email links expire after 5 minutes instead of 24 hours', 'Bug', 'In Review', 'High', 'Lena Park', ['blocker']],
]
const OTHERS = [
  'Search is slow on accounts with more than 10,000 projects', 'Add the import guide link to the Reports empty state', 'Dark mode: secondary buttons fail contrast on billing',
  'Feature flag rollout plan for 2.0', 'Launch post screenshots use the old dashboard', 'Onboarding checklist skips the invite step on mobile',
  'CSV export drops the time zone from dates', 'Reports panel flickers when the filter changes', 'Slack notifications send twice for mentions',
  'API rate limit headers missing on 429 answers', 'Translate the new onboarding screens into German', 'Translate the new onboarding screens into Spanish',
  'Remove the old pricing table component', 'Billing page shows VAT twice for EU customers', 'Project archive does not archive its reports',
  'Upgrade the charting library', 'Audit log misses role changes', 'Add SSO to the admin settings page', 'Invite email has a broken logo in Outlook',
  'Tooltip on the usage chart is cut off on small screens', 'Webhooks retry without backoff', 'Empty state for Projects', 'Status page link in the footer is wrong',
  'Keyboard shortcut for search clashes with the browser', 'Public API docs for the Reports endpoints', 'Accessibility: focus ring missing on the plan picker',
  'Delete account flow does not ask for the password', 'Trial banner shows on paid accounts after upgrade', 'Mobile: the side menu does not close after a tap',
  'Improve error text when an import file is too large', 'Data retention setting is not saved', 'Customer success dashboard for the launch week',
  'Load test the new billing tables', 'Usage email sends on the wrong day for Sydney', 'Add a dry run to the invoice migration', 'Health check for the export worker',
  'Reports: add a total row', 'Rename "Workspaces" to "Teams" in the settings', 'Session cookie is set after the payment sheet loads', 'Changelog entry for Atlas 2.0',
  'QA sign-off for 2.0 RC2', 'Update the sales deck with 2.0 screenshots', 'Price IDs for the 2027 plans in the billing provider', 'Training for the support team on 2.0',
  'Status emails go to spam for Gmail users', 'Remove the beta label from Reports',
]
const PEOPLE = ['Marco Rossi', 'Dev Iyer', 'Priya Shah', 'Lena Park', 'Aisha Bello', 'Tom Becker', null]
const STATUSES = ['To Do', 'In Progress', 'In Review', 'Done', 'Done', 'To Do']
const PRIORITIES = ['Medium', 'Low', 'High', 'Medium', 'Lowest']
const CATEGORY = { 'To Do': 'new', 'In Progress': 'indeterminate', 'In Review': 'indeterminate', Done: 'done' }

export function seedIssues({ now }) {
  const list = [
    ...BLOCKERS,
    ...OTHERS.map((title, i) => [title, /fails|missing|wrong|broken|drops|twice|not |flickers|cut off|clashes|spam|without/.test(title) ? 'Bug' : 'Task', STATUSES[i % STATUSES.length], PRIORITIES[i % PRIORITIES.length], PEOPLE[i % PEOPLE.length], i % 4 === 0 ? ['launch'] : []]),
  ]
  return list.map(([title, type, status, priority, assignee, labels], i) => ({
    n: i + 1,
    title,
    type,
    status,
    category: CATEGORY[status],
    priority,
    assignee,
    labels,
    description: `${title}.\n\nFound while getting Atlas 2.0 ready for launch.`,
    updated: new Date(now - (i + 1) * 5 * HOUR).toISOString(),
  }))
}

// [name, kind, days ago, text]
const DOCS = [
  ['Pricing 2027', 'doc', 3, 'Pricing 2027. Starter 12 USD per seat a month, Team 24 USD, Business 45 USD. Annual plans get two months free. Finance sign-off due 8 January. Owner: Priya Shah.'],
  ['Pricing 2027 – finance model', 'sheet', 4, 'Pricing model with seat counts, churn and revenue per plan for 2027.'],
  ['Pricing research: competitor plans', 'doc', 40, 'What five competitors charge per seat, and their free plans. Pricing pages read in October 2026.'],
  ['Atlas 2.0 launch plan', 'doc', 10, 'Scope, owners and dates for Atlas 2.0. Launch on 12 January 2027. Code freeze 7 January.'],
  ['Atlas 2.0 launch post', 'doc', 1, 'Draft blog post for the launch. Screenshot options A, B and C.'],
  ['Atlas 2.0 launch checklist', 'sheet', 2, 'Every launch task with its owner and status.'],
  ['QA report 2.0 RC1', 'doc', 2, 'Regression results for release candidate 1. Two known blockers: the Safari checkout bug and the invoice migration.'],
  ['Invoice migration runbook', 'doc', 1, 'How to run the invoice migration in batches of 5,000, with a dry run first.'],
  ['Onboarding screens – final copy', 'doc', 6, 'The text of each onboarding screen for Atlas 2.0.'],
  ['Design tokens changelog', 'doc', 3, 'Colour and spacing token changes, with the dark mode contrast fix.'],
  ['Support FAQ for 2.0', 'doc', 5, 'Answers for the support team about Reports, billing and the new onboarding.'],
  ['Sales deck 2.0', 'slides', 7, 'Slides for sales calls with the 2.0 screenshots.'],
  ['Release notes 2.0', 'doc', 2, 'What is new in Atlas 2.0, for customers.'],
  ['Feature flags plan', 'doc', 3, 'Which flags go on at launch, for 10% of accounts, and 100% a week later.'],
  ['Security review 2.0', 'pdf', 12, 'Findings of the security review of the new billing and the payment sheet.'],
  ['Customer interviews – Reports', 'doc', 30, 'Notes from eight interviews about the Reports panel.'],
  ['Q4 roadmap', 'slides', 60, 'The product roadmap for the fourth quarter of 2026.'],
  ['2027 roadmap draft', 'doc', 9, 'Themes for 2027: integrations, mobile, and the admin console.'],
  ['On-call rota January', 'sheet', 4, 'Who is on call each day in January, including launch week.'],
  ['Incident review: export outage', 'doc', 25, 'What happened in the export outage, and the follow-ups.'],
  ['Brand guidelines', 'pdf', 120, 'Logo, colours and voice.'],
  ['Press kit 2.0', 'doc', 4, 'Facts and quotes for the press on launch day.'],
  ['Partner pricing', 'doc', 50, 'Discounts for partners who resell Atlas. Not the list prices: those are in Pricing 2027.'],
  ['Hiring plan 2027', 'sheet', 15, 'Roles to hire in 2027.'],
  ['API changelog', 'doc', 6, 'Changes to the public API in 2.0.'],
  ['Accessibility audit', 'pdf', 20, 'Findings of the accessibility audit, with the plan picker focus issue.'],
  ['Mobile app beta notes', 'doc', 14, 'Feedback from the mobile beta testers.'],
  ['Team offsite agenda', 'doc', 35, 'Agenda for the team offsite in February.'],
  ['Launch day timeline', 'doc', 2, 'Hour by hour plan for 12 January: flags, post, emails, support.'],
  ['Retro: Atlas 1.9', 'doc', 80, 'What went well and what did not in the 1.9 release.'],
]
const MIME = {
  doc: 'application/vnd.google-apps.document',
  sheet: 'application/vnd.google-apps.spreadsheet',
  slides: 'application/vnd.google-apps.presentation',
  pdf: 'application/pdf',
}

export function seedDocs({ now }) {
  return DOCS.map(([name, kind, daysAgo, text], i) => {
    const id = `doc${String(i + 1).padStart(3, '0')}${name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12)}`
    return { id, name, mimeType: MIME[kind], modifiedTime: new Date(now - daysAgo * DAY).toISOString(), webViewLink: `https://docs.google.com/document/d/${id}/edit`, text, trashed: false }
  })
}

const INTEGRATIONS = {
  slack: { id: 'ia_slack_northwind', label: 'Slack' },
  jira: { id: 'ia_jira_northwind', label: 'Jira' },
  linear: { id: 'ia_linear_northwind', label: 'Linear' },
  googledrive: { id: 'ia_drive_northwind', label: 'Google Drive' },
}

// The team's connected accounts. Linear is left out unless asked for: with
// both, the teammate uses Jira (README, "Where bugs are filed").
export function seedAccounts({ now, connected = ['slack', 'jira', 'googledrive'] } = {}) {
  return connected.map((name) => {
    const { id, label } = INTEGRATIONS[name]
    const base = { id, tenant_id: TENANT_ID, status: 'active', integration: { name, label }, created_at: new Date(now - 30 * DAY).toISOString() }
    if (name === 'slack') return { ...base, data: seedSlack({ now }) }
    if (name === 'jira') {
      return {
        ...base,
        data: {
          projects: [
            { id: '10001', key: 'ATLAS', name: 'Atlas 2.0', issueTypes: ['Bug', 'Task', 'Story', 'Epic'] },
            { id: '10002', key: 'OPS', name: 'Operations', issueTypes: ['Task'] },
          ],
          issues: seedIssues({ now }).map((i) => ({ ...i, key: `ATLAS-${i.n}`, id: String(20000 + i.n), project: 'ATLAS' })),
        },
      }
    }
    if (name === 'linear') {
      return {
        ...base,
        data: {
          teams: [
            { id: 'team_atl', key: 'ATL', name: 'Atlas' },
            { id: 'team_web', key: 'WEB', name: 'Website' },
          ],
          issues: seedIssues({ now }).map((i) => ({ ...i, key: `ATL-${i.n}`, id: `lin_${i.n}`, team: 'team_atl' })),
        },
      }
    }
    return { ...base, data: { files: seedDocs({ now }) } }
  })
}
