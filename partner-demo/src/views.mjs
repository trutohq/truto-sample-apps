// Server-rendered pages. Every value from an app or the API goes through esc().
export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const money = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const STATUS_LABELS = { active: 'Active', reconnect: 'Reconnect' }
const statusLabel = (status) => STATUS_LABELS[status] || String(status ?? '').replace(/^./, (c) => c.toUpperCase())

function layout(title, body, { script } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Northwind Dental</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; color: #1a1a1a; background: #fafafa; }
  header { background: #fff; border-bottom: 1px solid #e5e5e5; padding: 0 24px; display: flex; gap: 0 24px; align-items: center; flex-wrap: wrap; }
  header strong { margin-right: auto; padding: 12px 0; }
  nav { display: flex; gap: 16px 24px; white-space: nowrap; }
  header a { color: #1a1a1a; text-decoration: none; padding: 12px 0; }
  header a[aria-current] { font-weight: 600; text-decoration: underline; }
  main { max-width: 860px; margin: 0 auto; padding: 24px; }
  h1 { font-size: 24px; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; background: #fff; }
  th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid #eee; vertical-align: top; }
  button { font: inherit; padding: 8px 16px; border: 1px solid #1a1a1a; background: #1a1a1a; color: #fff; border-radius: 6px; cursor: pointer; }
  button.secondary { background: #fff; color: #1a1a1a; }
  button { min-height: 44px; }
  button:hover { opacity: .85; }
  button:disabled { opacity: .5; cursor: default; }
  button:focus-visible, a:focus-visible { outline: 2px solid #1a56db; outline-offset: 2px; }
  h2 { font-size: 18px; margin: 24px 0 8px; }
  .actions { display: flex; gap: 12px; flex-wrap: wrap; margin: 16px 0; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .table-wrap { overflow-x: auto; }
  .apps { display: flex; gap: 12px; flex-wrap: wrap; margin: 16px 0 24px; }
  .note { padding: 12px 16px; border-radius: 6px; background: #fff7e0; border: 1px solid #f0d58a; margin: 16px 0; }
  .error { background: #fdecec; border-color: #f1b0b0; }
  pre { background: #fff; border: 1px solid #e5e5e5; padding: 12px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
  @media (max-width: 480px) { header { padding: 0 16px; } main { padding: 24px 16px; } nav { gap: 16px; } th, td { padding: 8px; } .invoice { white-space: normal; } .owed-col { display: none; } td .owed-inline { display: block; } }
  .nowrap { white-space: nowrap; }
  .id { overflow-wrap: anywhere; font-size: 14px; }
  .invoice { white-space: nowrap; }
  .owed-inline { display: none; font-weight: 600; }
  .status-reconnect { color: #a33; font-weight: 600; }
  .muted { color: #666; }
  .done { padding: 12px 16px; border-radius: 6px; background: #fff; border: 1px solid #e5e5e5; margin: 16px 0; }
  nav { flex-wrap: wrap; row-gap: 0; }
  a.button { display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 8px 16px; border: 1px solid #1a1a1a; border-radius: 6px; background: #fff; color: #1a1a1a; text-decoration: none; }
  a.button:hover { opacity: .85; }
  label { display: block; font-weight: 600; margin-bottom: 8px; }
  textarea { box-sizing: border-box; width: 100%; height: 160px; font: 13px/1.5 ui-monospace, monospace; padding: 12px; border: 1px solid #ccc; border-radius: 6px; }
  .prompt { background: #fff; border: 1px solid #e5e5e5; border-radius: 8px; padding: 8px 24px 24px; margin-top: 24px; font-size: 15px; overflow-wrap: anywhere; }
  .prompt h1 { font-size: 20px; margin: 16px 0 8px; }
  .prompt h2 { border-top: 1px solid #eee; padding-top: 24px; margin-top: 32px; }
  .prompt h3 { font-size: 16px; margin: 20px 0 6px; }
  .prompt table { display: block; overflow-x: auto; font-size: 14px; }
  .prompt code { font: 13px ui-monospace, monospace; background: #f3f3f3; padding: 1px 4px; border-radius: 4px; }
  .prompt pre code { background: none; padding: 0; }
  .prompt li:has(> input[type=checkbox]) { list-style: none; position: relative; margin: 0 0 6px -20px; padding-left: 24px; }
  .prompt li > input[type=checkbox] { position: absolute; left: 0; top: 4px; margin: 0; }
  @media (max-width: 480px) { .prompt { padding: 4px 16px 16px; } }
</style>
</head>
<body>
<header>
  <strong>Northwind Dental</strong>
  <nav>
  <a href="/" ${title === 'Connect apps' ? 'aria-current="page"' : ''}>Connect apps</a>
  <a href="/customers" ${title === 'Customers' ? 'aria-current="page"' : ''}>Customers</a>
  <a href="/agent" ${title === 'Agent access' ? 'aria-current="page"' : ''}>Agent access</a>
  <a href="/setup" ${title === 'Make this for yourself' ? 'aria-current="page"' : ''}>Make this for yourself</a>
  </nav>
</header>
<main>
${body}
</main>
${script ? `<script type="module" src="${esc(script)}"></script>` : ''}
</body>
</html>`
}

export function errorNote(message) {
  return `<p class="note error">${esc(message)}</p>`
}

export function connectPage({ accounts, apps, error }) {
  const rows = accounts
    .map(
      (a) => `<tr><td>${esc(a.label)}</td><td class="status-${esc(a.status)}">${esc(statusLabel(a.status))}</td><td class="muted id">${esc(String(a.id).slice(0, 8))}</td></tr>`
    )
    .join('')
  return layout(
    'Connect apps',
    `<h1>Connect apps</h1>
${error ? errorNote(error) : ''}
<div class="apps">
  ${apps.map((app) => `<button class="secondary" data-integration="${esc(app.integration)}">Connect ${esc(app.label)}</button>`).join('\n  ')}
</div>
<p class="note error" id="connect-error" hidden></p>
${
  accounts.length
    ? `<div class="table-wrap"><table><thead><tr><th>App</th><th>Status</th><th>Account</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p class="muted">No apps connected yet.</p>'
}`,
    { script: '/connect.js' }
  )
}

export function customersPage({ rows, counts, error }) {
  let body = '<h1>Customers</h1>'
  if (error) return layout('Customers', body + errorNote(error))
  body += `<p class="muted">${counts.contacts} contacts, ${counts.customers} customers and ${counts.invoices} invoices read through the Proxy API.</p>`
  if (rows.length === 0) {
    body += '<p>No contact has an unpaid invoice. Contacts and customers are matched by email, then by company name.</p>'
  } else {
    body += `<div class="table-wrap"><table><thead><tr><th>Contact</th><th>Open invoices</th><th class="num owed-col">Owed</th></tr></thead><tbody>${rows
      .map(
        ({ contact, invoices, owed }) => `<tr><td>${esc(contact.name)}<br><span class="muted id">${esc(contact.email || '')}</span><span class="owed-inline">Owed ${money(owed)}</span></td><td>${invoices
          .map((i) => `<span class="invoice">#${esc(i.number)}: ${money(i.balance)}</span>${i.dueDate ? ` <span class="muted nowrap">due ${esc(i.dueDate)}</span>` : ''}`)
          .join('<br>')}</td><td class="num owed-col">${money(owed)}</td></tr>`
      )
      .join('')}</tbody></table></div>`
  }
  return layout('Customers', body)
}

// The prompt that rebuilds this app, with Copy and Download. The Copy button
// shows once its script runs; without it, the page still offers the download.
export function setupPage({ markdown, html }) {
  return layout(
    'Make this for yourself',
    `<h1>Make this for yourself</h1>
<p class="muted">Paste this prompt into your coding agent in an empty folder, with your Truto API key ready.</p>
<div class="actions">
  <button type="button" id="copy-prompt" hidden>Copy prompt</button>
  <a class="button" href="/SETUP.md" download="SETUP.md">Download SETUP.md</a>
</div>
<div id="copy-by-hand" hidden>
  <label for="setup-prompt">Press <span id="copy-keys">Ctrl C</span> to copy the prompt</label>
  <textarea id="setup-prompt" readonly>${esc(markdown)}</textarea>
</div>
<article class="prompt">
${html}
</article>`,
    { script: '/setup.js' }
  )
}

export function agentPage({ servers, snippets, deleted, error, expiresInDays }) {
  let body = `<h1>Agent access</h1>
<p>Give an AI agent read-only access to each connected app, through one MCP server per account. Each server stops working after ${expiresInDays} days.</p>
${error ? errorNote(error) : ''}
${deleted !== undefined ? `<p class="done" role="status">${deleted === 0 ? 'No MCP servers to delete.' : `Deleted ${deleted} MCP server${deleted === 1 ? '' : 's'}.`}</p>` : ''}
<div class="actions">
  <form method="post" action="/api/mcp"><button>Create MCP servers</button></form>
  <form method="post" action="/api/mcp/delete"><button class="secondary">Delete MCP servers</button></form>
</div>`
  if (servers?.length) {
    body += `<p class="note">Copy these now: each URL is shown once. Anyone with a URL can read that app's data until the server stops working or you delete it.</p>
<h2>Claude Code</h2><pre>${esc(snippets.claudeCode)}</pre>
<h2>Cursor (.cursor/mcp.json)</h2><pre>${esc(snippets.cursor)}</pre>
<p>Then ask the agent: "Which of my HubSpot contacts have an unpaid QuickBooks invoice?"</p>`
  }
  return layout('Agent access', body)
}
