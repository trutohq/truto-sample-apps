// The Demo CRM and HR API: a read-only HTTP API over made-up records.
// Runs as a Cloudflare Worker, and on plain Node through src/node-server.mjs.

import { datasetFor } from './data.mjs'
import { API_VERSION, DEFAULT_LIMIT, MAX_LIMIT, RESOURCES, buildOpenApi } from './openapi.mjs'

const ROUTES = new Map(RESOURCES.map((r) => [`/${r.api}/${API_VERSION}/${r.path}`, r]))

class ApiError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

export function errorResponse(error) {
  return json(error.status, { error: { code: error.code, message: error.message } }, error.headers)
}

const encoder = new TextEncoder()

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

// Compares two keys in time that does not depend on where they differ.
// Both are hashed first so their lengths match; Web Crypto exists in Workers
// and in Node, so the same code runs in both.
export async function keysMatch(given, expected) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

async function authorize(request, env) {
  const expected = env.DEMO_API_KEY
  if (typeof expected !== 'string' || expected.length === 0) {
    throw new ApiError(503, 'not_configured', 'The server has no API key set.')
  }
  const header = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header)
  const unauthorized = new ApiError(401, 'unauthorized', 'Send the API key as "Authorization: Bearer <key>".', {
    'www-authenticate': 'Bearer',
  })
  if (!match) throw unauthorized
  if (!(await keysMatch(match[1], expected))) throw unauthorized
}

function encodeCursor(offset) {
  return btoa(JSON.stringify({ o: offset })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(cursor) {
  try {
    const text = atob(cursor.replace(/-/g, '+').replace(/_/g, '/'))
    const { o } = JSON.parse(text)
    if (Number.isInteger(o) && o > 0) return o
  } catch {
    // Falls through to the 400 below.
  }
  throw new ApiError(400, 'invalid_cursor', 'The cursor is not one this API gave out.')
}

function parseLimit(value) {
  if (value === null) return DEFAULT_LIMIT
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_LIMIT) {
    throw new ApiError(400, 'invalid_limit', `limit must be a whole number from 1 to ${MAX_LIMIT}.`)
  }
  return Number(value)
}

function applyFilters(records, resource, params) {
  let result = records
  for (const [name, filter] of Object.entries(resource.filters)) {
    const value = params.get(name)
    if (value === null) continue
    if (value === '') throw new ApiError(400, 'invalid_filter', `${name} must not be empty.`)
    if (filter.values && !filter.values.includes(value)) {
      throw new ApiError(400, 'invalid_filter', `${name} must be one of: ${filter.values.join(', ')}.`)
    }
    if (filter.search) {
      const needle = value.toLowerCase()
      result = result.filter((r) => filter.search.some((f) => String(r[f]).toLowerCase().includes(needle)))
    } else {
      result = result.filter((r) => String(r[filter.field]) === value)
    }
  }
  return result
}

function list(records, resource, url) {
  const params = url.searchParams
  const allowed = new Set(['limit', 'cursor', ...Object.keys(resource.filters)])
  for (const name of params.keys()) {
    if (!allowed.has(name)) {
      throw new ApiError(400, 'unknown_parameter', `${name} is not a parameter of ${resource.path}. It takes: ${[...allowed].join(', ')}.`)
    }
    if (params.getAll(name).length > 1) {
      throw new ApiError(400, 'repeated_parameter', `${name} appears more than once.`)
    }
  }
  const limit = parseLimit(params.get('limit'))
  const offset = params.has('cursor') ? decodeCursor(params.get('cursor')) : 0
  const matching = applyFilters(records, resource, params)
  const page = matching.slice(offset, offset + limit)
  const next = offset + limit < matching.length ? encodeCursor(offset + limit) : null
  return json(200, { data: page, next_cursor: next })
}

async function route(request, env, now) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'

  if (request.method !== 'GET') {
    throw new ApiError(405, 'method_not_allowed', 'This API is read-only. Only GET is allowed.', { allow: 'GET' })
  }

  if (path === '/') {
    return json(200, {
      name: 'Demo CRM and HR API',
      description: 'A fake, read-only API with made-up CRM and HR records.',
      openapi: `${url.origin}/openapi.json`,
    })
  }
  if (path === '/openapi.json') return json(200, buildOpenApi(url.origin))

  await authorize(request, env)

  const segments = path.split('/')
  const collectionPath = segments.slice(0, 4).join('/')
  const resource = ROUTES.get(collectionPath)
  if (!resource || segments.length > 5) {
    throw new ApiError(404, 'not_found', `No such path: ${path}. See /openapi.json for the paths.`)
  }
  const records = datasetFor(now)[resource.api][resource.path]

  if (segments.length === 4) return list(records, resource, url)

  if ([...url.searchParams.keys()].length > 0) {
    throw new ApiError(400, 'unknown_parameter', 'Getting one record takes no query parameters.')
  }
  let id
  try {
    id = decodeURIComponent(segments[4])
  } catch {
    throw new ApiError(400, 'invalid_id', 'The id in the path is not valid URL encoding.')
  }
  const record = records.find((r) => r.id === id)
  if (!record) throw new ApiError(404, 'not_found', `No ${resource.schema} has the id ${id}.`)
  return json(200, { data: record })
}

export async function handle(request, env, now = new Date()) {
  try {
    return await route(request, env, now)
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error)
    console.error('Unexpected error', error)
    return errorResponse(new ApiError(500, 'internal_error', 'Something went wrong.'))
  }
}

export default {
  fetch(request, env) {
    return handle(request, env ?? {})
  },
}
