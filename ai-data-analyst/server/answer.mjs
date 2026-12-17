// Turns an answer (from Claude or a ready-made question) into what the page
// shows: the text, a chart drawn from one stored result, and the rows the
// numbers came from. It also checks each number in the text against the
// results of this question, so a number made up in the text is flagged.
import { TABLES } from './dataset.mjs'
import { QueryError } from './query.mjs'

export const CHART_TYPES = ['bar', 'line', 'number', 'table', 'none']
// The most source rows shown for each table.
export const MAX_SOURCE_ROWS = 100
// The most rows a chart draws.
export const MAX_CHART_ROWS = 100
export const MAX_TEXT_LENGTH = 2000

// Checks an answer and builds what the page shows. Throws QueryError when the
// answer points at a result or a column that does not exist.
export function buildAnswer(input, { store, tables, question = '' }) {
  if (!input || typeof input !== 'object') throw new QueryError('The answer must be an object.')
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!text) throw new QueryError('The answer needs a text.')
  if (text.length > MAX_TEXT_LENGTH) throw new QueryError(`The text is too long: keep it under ${MAX_TEXT_LENGTH} characters.`)

  const chart = buildChart(input.chart, store)
  const ids = new Set(Array.isArray(input.source_result_ids) ? input.source_result_ids.map(String) : [])
  if (chart) ids.add(chart.result_id)
  for (const id of ids) store.get(id)
  const sources = sourceRows([...ids].map((id) => store.get(id)), tables)
  return {
    text,
    chart,
    sources,
    // Numbers in the text that none of this question's results hold.
    unchecked: numbersNotInData(text, store.all(), question),
  }
}

function buildChart(spec, store) {
  if (!spec || spec.type === 'none') return null
  if (!CHART_TYPES.includes(spec.type)) throw new QueryError(`Unknown chart type "${spec.type}". Use one of: ${CHART_TYPES.join(', ')}.`)
  const result = store.get(spec.result_id)
  const columns = result.columns
  const has = (c) => columns.includes(c)
  if (spec.type === 'table') {
    return { type: 'table', title: titleOf(spec), result_id: result.id, columns, rows: result.rows.slice(0, MAX_CHART_ROWS), row_count: result.row_count }
  }
  if (spec.type === 'number') {
    const y = spec.y || columns.find((c) => typeof result.rows[0]?.[c] === 'number')
    if (!y || !has(y)) throw new QueryError(`A number chart needs y, a number column of ${result.id}. Its columns: ${columns.join(', ')}.`)
    return { type: 'number', title: titleOf(spec), result_id: result.id, y, value: result.rows[0]?.[y] ?? null }
  }
  if (!spec.x || !has(spec.x)) throw new QueryError(`A ${spec.type} chart needs x, a column of ${result.id}. Its columns: ${columns.join(', ')}.`)
  if (!spec.y || !has(spec.y)) throw new QueryError(`A ${spec.type} chart needs y, a column of ${result.id}. Its columns: ${columns.join(', ')}.`)
  if (result.rows.some((r) => r[spec.y] !== null && typeof r[spec.y] !== 'number')) throw new QueryError(`y must be a number column; ${spec.y} is not.`)
  return {
    type: spec.type,
    title: titleOf(spec),
    result_id: result.id,
    x: spec.x,
    y: spec.y,
    rows: result.rows.slice(0, MAX_CHART_ROWS).map((r) => ({ [spec.x]: r[spec.x] === null ? '(none)' : r[spec.x], [spec.y]: r[spec.y] })),
    row_count: result.row_count,
  }
}

const titleOf = (spec) => (typeof spec.title === 'string' ? spec.title.slice(0, 200) : '')

// The records behind the given results, per table, with the table's own
// columns for showing (TABLES.show). Calculations point at the records of the
// results they were made from.
export function sourceRows(results, tables) {
  const byTable = new Map()
  for (const result of results) {
    for (const s of result.sources || []) {
      if (!byTable.has(s.table)) byTable.set(s.table, new Set())
      for (const id of s.ids) byTable.get(s.table).add(id)
    }
  }
  const out = []
  for (const [table, ids] of byTable) {
    const def = TABLES[table]
    const rows = tables[table] || []
    const picked = rows.filter((r) => ids.has(r.id))
    out.push({
      table,
      label: def.label,
      columns: def.show,
      rows: picked.slice(0, MAX_SOURCE_ROWS).map((r) => Object.fromEntries(['id', ...def.show].map((c) => [c, r[c] ?? null]))),
      row_count: picked.length,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// The number check

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const UNITS = 'days?|weeks?|months?|years?|hours?|minutes?|quarters?'
// Text that holds numbers but no data: dates, months with a day or a year,
// quarters, durations ("30 days"), and ordinals ("3rd").
const NOT_DATA = [
  /\b\d{4}-\d{2}(?:-\d{2})?\b/g,
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,
  new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, 'gi'),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\b(?:,?\\s+\\d{4})?`, 'gi'),
  new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{4}\\b`, 'gi'),
  /\bQ[1-4](?:\s+\d{4})?\b/gi,
  new RegExp(`\\b\\d+(?:\\.\\d+)?(?:[\\s-]+(?:${UNITS}))\\b`, 'gi'),
  /\b\d+(?:st|nd|rd|th)\b/gi,
]
// A number as written: "$12,345.50", "12.5%", "$1.2M", "40k", "-3".
const NUMBER = /(?<![\w.])([-−]?)([$€£]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(%|k\b|K\b|m\b|M\b|million\b|thousand\b|bn\b|billion\b)?/g
const MULTIPLIER = { k: 1e3, K: 1e3, thousand: 1e3, m: 1e6, M: 1e6, million: 1e6, bn: 1e9, billion: 1e9 }

// The numbers written in a text, as { text, value, step }: `step` is how far
// the written number can be from the true one through rounding.
export function numbersIn(text) {
  let rest = String(text)
  for (const pattern of NOT_DATA) rest = rest.replace(pattern, ' ')
  const out = []
  for (const m of rest.matchAll(NUMBER)) {
    const [whole, , currency, digits, decimals = '', suffix = ''] = m
    const places = decimals.length
    const mult = MULTIPLIER[suffix] || 1
    const value = Number(`${digits.replace(/,/g, '')}${places ? `.${decimals}` : ''}`) * mult
    // A bare year (2025) is a date, not data.
    if (!currency && !suffix && !places && !digits.includes(',') && value >= 1900 && value <= 2100) continue
    out.push({ text: whole.trim(), value, step: (0.5 * mult) / 10 ** places })
  }
  return out
}

// The numbers in `text` that no cell, row count or result size of `results`
// holds, at the rounding the text uses. Numbers that are also in the question
// ("the top 10") are not checked.
export function numbersNotInData(text, results, question = '') {
  const known = []
  for (const r of results) {
    known.push(r.row_count, r.rows.length)
    for (const row of r.rows) for (const v of Object.values(row)) if (typeof v === 'number' && Number.isFinite(v)) known.push(v)
  }
  const fromQuestion = new Set(numbersIn(question).map((n) => n.value))
  const absKnown = known.map(Math.abs)
  return numbersIn(text)
    .filter((n) => !fromQuestion.has(n.value))
    .filter((n) => !absKnown.some((k) => Math.abs(k - n.value) <= n.step + 1e-9))
    .map((n) => n.text)
}
