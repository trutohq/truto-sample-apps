// Google Drive through Truto's Proxy API. Resources (Truto's Google Drive
// integration): drive-files (files.list, with Drive's `q` search) and
// drive-file-export (files.export, Google Docs only). Read-only: the
// teammate never changes a file. Needs drive.readonly (or drive.file).
const query = (accountId, extra = {}) => ({ integrated_account_id: accountId, ...extra })

// The longest piece of a document the teammate reads, so one document cannot fill Claude's context.
export const MAX_DOC_CHARS = 8000

const quote = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const toDoc = (f) => ({ id: f.id, name: f.name, type: f.mimeType, modified: f.modifiedTime || null, url: f.webViewLink || null })

export async function searchDocs(truto, accountId, text, { max = 10 } = {}) {
  const q = `fullText contains ${quote(text)} and trashed = false`
  const { items, more } = await truto.listPages(
    '/proxy/drive-files',
    query(accountId, { q, pageSize: max, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)' }),
    { max }
  )
  return { docs: items.map(toDoc), more }
}

// A Google Doc's text. Drive exports only Google Docs, Sheets and Slides.
export async function readDoc(truto, accountId, fileId) {
  const answer = await truto.get(`/proxy/drive-file-export/${encodeURIComponent(fileId)}`, query(accountId, { mimeType: 'text/plain' }))
  const text = typeof answer === 'string' ? answer : String(answer?.result ?? answer?.content ?? answer?.text ?? '')
  return { text: text.slice(0, MAX_DOC_CHARS), cut: text.length > MAX_DOC_CHARS }
}
