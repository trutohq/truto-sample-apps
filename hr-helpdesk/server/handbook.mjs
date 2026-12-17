// The handbook: the Google Docs in one Google Drive folder, read through
// Truto's Proxy API and searched on this server. Read-only: every call is a GET.
//
// Google Drive's own rules (developers.google.com/drive/api/reference/rest/v3/files):
// - files.list takes `q`: "'<folder id>' in parents and trashed=false" lists a folder.
// - files.get on an id that is not there answers 404 notFound.
// - files.export turns a Google Doc into text/plain; it works only on Google Docs.
// Truto weighs an export as 2 calls on its Google app, and the free plan has
// 2,500 (truto.one/docs/guides/integrations/google), so each doc is exported
// once and kept until its modifiedTime changes.
//
// The Truto resource names are not yet confirmed against a live Drive
// account: they are kept in this one table (truto.one/integrations/detail/googledrive).
import { AppError, SAY } from './errors.mjs'
import { TrutoApiError } from './truto.mjs'

export const RESOURCES = {
  files: 'files',
  fileExport: 'file_exports',
}

export const FOLDER_TYPE = 'application/vnd.google-apps.folder'
export const DOC_TYPE = 'application/vnd.google-apps.document'
const LIST_TTL_MS = 5 * 60_000
const MAX_EXCERPT = 700

// Words that say nothing about which policy is meant.
const STOP = new Set(
  'a an and are as at be can could do does for from get have how i if in is it its me my of on or our over policy policies rule rules should the there this to us we what whats when where which who will with would you your about any much many long'.split(' ')
)

// Other words people use for leave: "Will my vacation carry over?" is about
// the leave doc, not about anything else that carries over.
const SAME_AS = { vacation: 'leave', pto: 'leave' }

export function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .map((w) => SAME_AS[w] || w)
}

// The best paragraphs for a question, scored by the rarer words they share
// with it (a word in every doc counts for little, a word in none counts
// most). A doc must share at least half the question's weight: "bring my dog
// to the office" does not find the remote-work doc through "office" alone.
export const MIN_COVER = 0.5

export function searchDocs(docs, query, { limit = 2 } = {}) {
  const asked = [...new Set(words(query))]
  if (!asked.length || !docs.length) return []
  const docWords = docs.map((d) => new Set(words(`${d.title}\n${d.text}`)))
  const weight = Object.fromEntries(asked.map((w) => [w, Math.log((docs.length + 1) / (docWords.filter((s) => s.has(w)).length || 1))]))
  const total = asked.reduce((sum, w) => sum + weight[w], 0)
  const hits = []
  docs.forEach((doc, i) => {
    const covered = asked.reduce((sum, w) => sum + (docWords[i].has(w) ? weight[w] : 0), 0)
    if (!covered || covered < total * MIN_COVER) return
    const titleWords = new Set(words(doc.title))
    const paragraphs = doc.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    let best = { score: 0, text: paragraphs[0] || '' }
    for (const p of paragraphs) {
      const pw = new Set(words(p))
      const score = asked.reduce((sum, w) => sum + (pw.has(w) ? weight[w] : 0), 0)
      if (score > best.score) best = { score, text: p }
    }
    const titleScore = asked.reduce((sum, w) => sum + (titleWords.has(w) ? weight[w] * 2 : 0), 0)
    const score = best.score + titleScore
    if (score > 0) hits.push({ title: doc.title, url: doc.url, excerpt: best.text.slice(0, MAX_EXCERPT), score })
  })
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

export function createHandbook({ truto, accountId, folderId = null, now = () => Date.now() }) {
  const query = (extra = {}) => ({ integrated_account_id: accountId, ...extra })
  const texts = new Map()
  let folder = folderId ? null : undefined
  let listed = null

  async function findFolder() {
    if (folderId) {
      if (folder) return folder
      try {
        const found = await truto.get(`/proxy/${RESOURCES.files}/${encodeURIComponent(folderId)}`, query({ fields: 'id,name,mimeType,trashed' }))
        if (found?.trashed || (found?.mimeType && found.mimeType !== FOLDER_TYPE)) throw new AppError(409, SAY.wrongHandbookFolder, 'no_handbook_folder')
      } catch (error) {
        if (error instanceof TrutoApiError && error.status === 404 && error.remote) throw new AppError(409, SAY.wrongHandbookFolder, 'no_handbook_folder')
        throw error
      }
      folder = folderId
      return folder
    }
    if (folder) return folder
    const found = await truto.listAll(
      `/proxy/${RESOURCES.files}`,
      query({ q: `name='Handbook' and mimeType='${FOLDER_TYPE}' and trashed=false`, fields: 'nextPageToken,files(id,name)' }),
      { max: 1 }
    )
    if (!found.length) throw new AppError(409, SAY.noHandbookFolder, 'no_handbook_folder')
    folder = found[0].id
    return folder
  }

  async function listDocs() {
    if (listed && now() - listed.at < LIST_TTL_MS) return listed.docs
    const id = await findFolder()
    const files = await truto.listAll(
      `/proxy/${RESOURCES.files}`,
      query({ q: `'${id}' in parents and mimeType='${DOC_TYPE}' and trashed=false`, fields: 'nextPageToken,files(id,name,modifiedTime,webViewLink)' }),
      { max: 200 }
    )
    if (!files.length) throw new AppError(409, SAY.emptyHandbook, 'empty_handbook')
    listed = { at: now(), docs: files }
    return files
  }

  async function textOf(file) {
    const kept = texts.get(file.id)
    if (kept && kept.modifiedTime === file.modifiedTime) return kept.text
    const text = await truto.get(`/proxy/${RESOURCES.fileExport}/${encodeURIComponent(file.id)}`, query({ mimeType: 'text/plain' }))
    const clean = typeof text === 'string' ? text.replace(/^﻿/, '').replace(/\r\n/g, '\n') : ''
    texts.set(file.id, { modifiedTime: file.modifiedTime, text: clean })
    return clean
  }

  return {
    async search(question) {
      const files = await listDocs()
      const docs = []
      for (const file of files) docs.push({ title: file.name, url: file.webViewLink || null, text: await textOf(file) })
      return searchDocs(docs, question)
    },
  }
}
