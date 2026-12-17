// The one place numbers come from. Claude and the ready-made questions both
// ask for numbers through runQuery and calculate; neither ever adds up rows
// itself. Every result is kept under an id, with the rows it came from, so a
// chart, the source rows and the number check all point back to it.
import { TABLES } from './dataset.mjs'

export class QueryError extends Error {
  constructor(message) {
    super(message)
    this.name = 'QueryError'
  }
}

// The most rows one result keeps.
export const MAX_RESULT_ROWS = 1000

const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'contains', 'is_empty', 'not_empty', 'in_result', 'not_in_result']
const METRIC_OPS = ['count', 'sum', 'avg', 'min', 'max', 'count_distinct', 'median']
const BUCKETS = ['day', 'week', 'month', 'quarter', 'year']
const CALC_OPS = ['difference', 'ratio', 'percent_change', 'share', 'compare']

// A result shows at most MAX_RESULT_ROWS rows, but the store also keeps every
// row it matched (`allRows`), apart from what is shown. A join (in_result) and
// a lookup by value (calculate's `where`) read those, so a large account never
// loses the rows past the shown ones.
export function createResultStore() {
  const results = new Map()
  const everything = new Map()
  return {
    add(result, allRows = result.rows) {
      const id = `r${results.size + 1}`
      const stored = { ...result, id }
      results.set(id, stored)
      everything.set(id, allRows)
      return stored
    },
    allRows(id) {
      const found = this.get(id)
      return everything.get(found.id)
    },
    get(id) {
      const found = results.get(String(id))
      if (!found) throw new QueryError(`There is no result "${id}". Results so far: ${[...results.keys()].join(', ') || 'none'}.`)
      return found
    },
    has: (id) => results.has(String(id)),
    all: () => [...results.values()],
  }
}

const empty = (v) => v === null || v === undefined || v === ''

// Compares two cell values: numbers as numbers, everything else as text
// (dates are 'YYYY-MM-DD', so text order is date order).
function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'number' && !empty(b) && Number.isFinite(Number(b))) return a - Number(b)
  return String(a).localeCompare(String(b))
}

function same(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') return String(a) === String(b)
  if (typeof a === 'number' && !empty(b)) return a === Number(b)
  return String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()
}

// The bucket a date falls in: month '2026-03', quarter '2026-Q1', week the
// Monday that starts it, year '2026'.
export function bucketOf(date, bucket) {
  if (empty(date)) return null
  const d = String(date).slice(0, 10)
  if (bucket === 'day') return d
  if (bucket === 'month') return d.slice(0, 7)
  if (bucket === 'year') return d.slice(0, 4)
  if (bucket === 'quarter') return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`
  if (bucket === 'week') {
    const ms = Date.parse(`${d}T00:00:00Z`)
    const weekday = (new Date(ms).getUTCDay() + 6) % 7
    return new Date(ms - weekday * 86_400_000).toISOString().slice(0, 10)
  }
  throw new QueryError(`Unknown bucket "${bucket}". Use one of: ${BUCKETS.join(', ')}.`)
}

const round = (n, places = 2) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10 ** places) / 10 ** places : null)

function tableOf(tables, name) {
  if (!TABLES[name]) throw new QueryError(`There is no table "${name}". Tables: ${Object.keys(TABLES).join(', ')}.`)
  const rows = tables[name]
  if (!rows) throw new QueryError(`The table "${name}" comes from ${TABLES[name].app}, which is not connected. Connected tables: ${Object.keys(tables).join(', ') || 'none'}.`)
  return { def: TABLES[name], rows }
}

function checkColumn(def, column, what) {
  if (!def.columns.includes(column)) throw new QueryError(`${what}: "${column}" is not a column. Columns: ${def.columns.join(', ')}.`)
}

function asList(value, what) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new QueryError(`${what} must be a list.`)
  return value
}

// Runs one query over one table and stores its result.
export function runQuery(tables, spec, store) {
  if (!spec || typeof spec !== 'object') throw new QueryError('The query must be an object.')
  const { def, rows } = tableOf(tables, spec.table)
  const filters = asList(spec.filters, 'filters')
  const groupBy = asList(spec.group_by, 'group_by').map((g) => (typeof g === 'string' ? { column: g } : g))
  const metrics = asList(spec.metrics, 'metrics')
  const sort = asList(spec.sort, 'sort').map((s) => (typeof s === 'string' ? { column: s } : s))
  // `asked` is the limit the query gives (a top 5 stays 5 in a join);
  // `limit` also caps what the result shows at MAX_RESULT_ROWS.
  const asked = spec.limit === undefined || spec.limit === null ? Infinity : Math.max(1, Math.floor(Number(spec.limit)) || Infinity)
  const limit = Math.min(asked, MAX_RESULT_ROWS)

  // Filters -----------------------------------------------------------------
  const tests = filters.map((f) => {
    if (!f || !FILTER_OPS.includes(f.op)) throw new QueryError(`Unknown filter op "${f?.op}". Use one of: ${FILTER_OPS.join(', ')}.`)
    checkColumn(def, f.column, 'Filter')
    const { column, op, value } = f
    if (op === 'in_result' || op === 'not_in_result') {
      const source = store.get(f.result_id)
      const from = f.result_column || column
      if (!source.columns.includes(from)) throw new QueryError(`Result ${source.id} has no column "${from}". Its columns: ${source.columns.join(', ')}.`)
      const values = new Set(store.allRows(source.id).map((r) => r[from]).filter((v) => !empty(v)).map((v) => String(v).toLowerCase()))
      const inside = (row) => !empty(row[column]) && values.has(String(row[column]).toLowerCase())
      return op === 'in_result' ? inside : (row) => !empty(row[column]) && !inside(row)
    }
    if (['in', 'not_in'].includes(op) && !Array.isArray(value)) throw new QueryError(`Filter "${op}" on ${column} needs a list as its value.`)
    if (!['is_empty', 'not_empty', 'in', 'not_in'].includes(op) && (value === undefined || value === null)) throw new QueryError(`Filter "${op}" on ${column} needs a value.`)
    switch (op) {
      case 'eq':
        return (row) => same(row[column], value)
      case 'ne':
        return (row) => !same(row[column], value)
      case 'gt':
        return (row) => !empty(row[column]) && compare(row[column], value) > 0
      case 'gte':
        return (row) => !empty(row[column]) && compare(row[column], value) >= 0
      case 'lt':
        return (row) => !empty(row[column]) && compare(row[column], value) < 0
      case 'lte':
        return (row) => !empty(row[column]) && compare(row[column], value) <= 0
      case 'in':
        return (row) => value.some((v) => same(row[column], v))
      case 'not_in':
        return (row) => !value.some((v) => same(row[column], v))
      case 'contains':
        return (row) => String(row[column] ?? '').toLowerCase().includes(String(value).toLowerCase())
      case 'is_empty':
        return (row) => empty(row[column])
      default:
        return (row) => !empty(row[column])
    }
  })
  const matched = rows.filter((row) => tests.every((t) => t(row)))

  // A list of rows, without grouping -------------------------------------------
  if (!groupBy.length && !metrics.length) {
    const columns = asList(spec.columns, 'columns').length ? spec.columns : ['id', ...def.show]
    for (const c of columns) checkColumn(def, c, 'Columns')
    let list = matched
    if (sort.length) list = sortRows(list, sort, columns.concat(def.columns))
    const kept = list.slice(0, limit)
    const pick = (row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))
    return store.add(
      {
        kind: 'rows',
        table: spec.table,
        columns,
        rows: kept.map(pick),
        row_count: list.length,
        sources: [{ table: spec.table, ids: kept.map((r) => r.id) }],
        spec,
      },
      list.slice(0, asked).map(pick),
    )
  }

  // Groups and metrics -----------------------------------------------------------
  const keys = groupBy.map((g) => {
    checkColumn(def, g.column, 'group_by')
    if (g.bucket) {
      if (!BUCKETS.includes(g.bucket)) throw new QueryError(`Unknown bucket "${g.bucket}". Use one of: ${BUCKETS.join(', ')}.`)
      if (!def.dates.includes(g.column)) throw new QueryError(`Only date columns can have a bucket. Date columns of ${spec.table}: ${def.dates.join(', ') || 'none'}.`)
      return { name: `${g.column}_${g.bucket}`, of: (row) => bucketOf(row[g.column], g.bucket) }
    }
    return { name: g.column, of: (row) => row[g.column] ?? null }
  })
  const outMetrics = (metrics.length ? metrics : [{ op: 'count' }]).map((m) => {
    if (!m || !METRIC_OPS.includes(m.op)) throw new QueryError(`Unknown metric op "${m?.op}". Use one of: ${METRIC_OPS.join(', ')}.`)
    if (m.op !== 'count') {
      if (!m.column) throw new QueryError(`The metric "${m.op}" needs a column.`)
      checkColumn(def, m.column, 'Metric')
    }
    return { ...m, name: m.as || (m.op === 'count' ? 'count' : `${m.op}_${m.column}`) }
  })
  const groups = new Map()
  for (const row of matched) {
    const values = keys.map((k) => k.of(row))
    const key = JSON.stringify(values)
    if (!groups.has(key)) groups.set(key, { values, rows: [] })
    groups.get(key).rows.push(row)
  }
  // With no group, one row over everything, also when nothing matched.
  if (!keys.length && groups.size === 0) groups.set('[]', { values: [], rows: [] })

  const out = []
  for (const { values, rows: groupRows } of groups.values()) {
    const row = Object.fromEntries(keys.map((k, i) => [k.name, values[i]]))
    for (const m of outMetrics) row[m.name] = metric(m, groupRows, def)
    out.push(row)
  }
  const columns = [...keys.map((k) => k.name), ...outMetrics.map((m) => m.name)]
  // Date buckets read best in time order; otherwise the order asked for.
  const order = sort.length ? sort : keys.length && groupBy[0].bucket ? [{ column: keys[0].name, direction: 'asc' }] : []
  const sorted = order.length ? sortRows(out, order, columns) : out
  return store.add(
    {
      kind: 'aggregate',
      table: spec.table,
      columns,
      rows: sorted.slice(0, limit),
      row_count: sorted.length,
      sources: [{ table: spec.table, ids: matched.map((r) => r.id) }],
      spec,
    },
    sorted.slice(0, asked),
  )
}

function metric(m, rows, def) {
  if (m.op === 'count') return rows.length
  const values = rows.map((r) => r[m.column]).filter((v) => !empty(v))
  if (m.op === 'count_distinct') return new Set(values.map((v) => String(v).toLowerCase())).size
  if (def.money.includes(m.column)) {
    const currencies = new Set(rows.filter((r) => !empty(r[m.column])).map((r) => r.currency))
    if (currencies.size > 1) {
      throw new QueryError(`${m.column} mixes currencies (${[...currencies].join(', ')}). Group by currency, or filter on one currency.`)
    }
  }
  const numbers = values.map(Number).filter(Number.isFinite)
  if (!numbers.length) return null
  if (m.op === 'sum') return round(numbers.reduce((a, b) => a + b, 0))
  if (m.op === 'avg') return round(numbers.reduce((a, b) => a + b, 0) / numbers.length, 1)
  if (m.op === 'min') return Math.min(...numbers)
  if (m.op === 'max') return Math.max(...numbers)
  const s = [...numbers].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2, 1)
}

function sortRows(rows, sort, columns) {
  for (const s of sort) {
    if (!columns.includes(s.column)) throw new QueryError(`Cannot sort by "${s.column}". Columns: ${[...new Set(columns)].join(', ')}.`)
  }
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const x = a[s.column]
      const y = b[s.column]
      // Empty values go last either way.
      if (empty(x) && empty(y)) continue
      if (empty(x)) return 1
      if (empty(y)) return -1
      const c = compare(x, y)
      if (c) return s.direction === 'desc' ? -c : c
    }
    return 0
  })
}

// One value of a stored result: by row number (0 first) or by a match on a column.
function valueOf(ref, store) {
  if (!ref || typeof ref !== 'object') throw new QueryError('Each value needs result_id and column.')
  const result = store.get(ref.result_id)
  if (!result.columns.includes(ref.column)) throw new QueryError(`Result ${result.id} has no column "${ref.column}". Its columns: ${result.columns.join(', ')}.`)
  const all = store.allRows(result.id)
  let row
  if (ref.where && typeof ref.where === 'object') {
    const { column: col, value: want } = ref.where
    if (!result.columns.includes(col)) throw new QueryError(`where: result ${result.id} has no column "${col}". Its columns: ${result.columns.join(', ')}.`)
    row = all.find((r) => same(r[col], want))
    if (!row) throw new QueryError(`Result ${result.id} has no row where ${col} is ${JSON.stringify(want)}.`)
  } else {
    const index = Number(ref.row ?? 0)
    row = all[index]
    if (!row) throw new QueryError(`Result ${result.id} has no row ${index} (it has ${all.length}).`)
  }
  const value = row[ref.column]
  return { value: typeof value === 'number' ? value : value === null ? null : Number(value), result }
}

// Maths between values of stored results, stored as a result of its own:
// difference (a − b), ratio (a ÷ b), percent_change (a compared with b, in %),
// share (a as a % of b), and compare (the values side by side, for a chart).
export function calculate(spec, store) {
  if (!spec || !CALC_OPS.includes(spec.op)) throw new QueryError(`Unknown calculation "${spec?.op}". Use one of: ${CALC_OPS.join(', ')}.`)
  const sourcesFrom = (results) => {
    const byTable = new Map()
    for (const r of results) for (const s of r.sources) byTable.set(s.table, [...(byTable.get(s.table) || []), ...s.ids])
    return [...byTable].map(([table, ids]) => ({ table, ids: [...new Set(ids)] }))
  }
  if (spec.op === 'compare') {
    const items = asList(spec.values, 'values')
    if (items.length < 1) throw new QueryError('compare needs at least one value.')
    const got = items.map((ref) => ({ ...valueOf(ref, store), label: String(ref.label || `${ref.result_id} ${ref.column}`) }))
    return store.add({
      kind: 'calculation',
      op: 'compare',
      columns: ['label', 'value'],
      rows: got.map((g) => ({ label: g.label, value: g.value })),
      row_count: got.length,
      sources: sourcesFrom(got.map((g) => g.result)),
      spec,
    })
  }
  const a = valueOf(spec.a, store)
  const b = valueOf(spec.b, store)
  if (a.value === null || b.value === null || !Number.isFinite(a.value) || !Number.isFinite(b.value)) throw new QueryError('Both values must be numbers.')
  let value
  if (spec.op === 'difference') value = round(a.value - b.value)
  else if (b.value === 0) value = null
  else if (spec.op === 'ratio') value = round(a.value / b.value)
  else if (spec.op === 'percent_change') value = round(((a.value - b.value) / Math.abs(b.value)) * 100, 1)
  else value = round((a.value / b.value) * 100, 1)
  return store.add({
    kind: 'calculation',
    op: spec.op,
    columns: ['a', 'b', 'value'],
    rows: [{ a: a.value, b: b.value, value }],
    row_count: 1,
    label: spec.label || null,
    sources: sourcesFrom([a.result, b.result]),
    spec,
  })
}
