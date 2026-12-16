// Minimal Supabase REST client for Vercel serverless functions (no deps).
import { Buffer } from 'node:buffer'

const env = (globalThis.process && globalThis.process.env) || {}

// Public project values (same ones the website already ships to the browser).
const FALLBACK_URL = 'https://eatvlsqtnkqtvfdollic.supabase.co'
const FALLBACK_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVhdHZsc3F0bmtxdHZmZG9sbGljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM1MjU1MDAsImV4cCI6MjA4OTEwMTUwMH0.tvggl6b9QGGm34OLSG4t92m-jIebPcDP4b3JtLZMSec'

export const SUPABASE_URL = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || FALLBACK_URL).replace(/\/+$/, '')
export const SUPABASE_KEY =
  env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || FALLBACK_ANON

export class DbError extends Error {
  constructor(message, status, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

function headers(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  }
}

async function parse(res) {
  const text = await res.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!res.ok) {
    const msg = (data && (data.message || data.error || data.msg)) || `HTTP ${res.status}`
    throw new DbError(String(msg), res.status, data)
  }
  return data
}

/**
 * REST request against PostgREST.
 * @param {string} method GET|POST|PATCH|DELETE
 * @param {string} table
 * @param {object} opts { query: URLSearchParams|string, body, prefer, count }
 */
export async function rest(method, table, { query = '', body, prefer, count } = {}) {
  const qs = typeof query === 'string' ? query : query.toString()
  const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}${qs ? `?${qs}` : ''}`
  const preferParts = []
  if (prefer) preferParts.push(prefer)
  if (count) preferParts.push(`count=${count}`)
  const res = await fetch(url, {
    method,
    headers: headers(preferParts.length ? { Prefer: preferParts.join(',') } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await parse(res)
  if (count) {
    const range = res.headers.get('content-range') || ''
    const total = Number(range.split('/')[1])
    return { data, total: Number.isFinite(total) ? total : null }
  }
  return data
}

export async function rpc(fn, args = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fn)}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(args),
  })
  return parse(res)
}

export async function uploadToStorage(bucket, path, bytes, contentType) {
  const url = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucket)}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': contentType || 'application/octet-stream',
      'x-upsert': 'true',
      'cache-control': '3600',
    },
    body: bytes,
  })
  await parse(res)
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`
}

export async function deleteFromStorage(bucket, paths) {
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    headers: headers(),
    body: JSON.stringify({ prefixes: paths }),
  })
  return parse(res)
}

export async function listStorage(bucket, prefix = '', limit = 100, offset = 0) {
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ prefix, limit, offset, sortBy: { column: 'created_at', order: 'desc' } }),
  })
  return parse(res)
}

export function getOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()
  return host ? `${proto}://${host}` : ''
}

export async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8')
    return req.body // already parsed object
  }
  const chunks = []
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c)
  return Buffer.concat(chunks).toString('utf8')
}
