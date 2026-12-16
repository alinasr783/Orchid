// OAuth 2.1 endpoints for the MCP server (PKCE + dynamic client registration).
//   /.well-known/oauth-protected-resource     -> ?action=protected-resource
//   /.well-known/oauth-authorization-server   -> ?action=authorization-server
//   /api/oauth/register | authorize | token | revoke
// The password is checked inside Postgres (bcrypt) — see sql/mcp_setup.sql.

import { randomBytes } from 'node:crypto'
import { rpc, getOrigin, readBody } from '../_lib/db.js'

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, mcp-protocol-version')
}

function json(res, status, data) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.status(status).send(JSON.stringify(data))
}

function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

async function params(req) {
  const out = {}
  const url = new URL(req.url, 'http://x')
  for (const [k, v] of url.searchParams) out[k] = v
  if (req.method === 'POST') {
    const body = await readBody(req)
    if (body && typeof body === 'object') Object.assign(out, body)
    else if (typeof body === 'string' && body) {
      const ct = String(req.headers['content-type'] || '')
      if (ct.includes('application/json')) {
        try {
          Object.assign(out, JSON.parse(body))
        } catch {
          /* ignore */
        }
      } else {
        for (const [k, v] of new URLSearchParams(body)) out[k] = v
      }
    }
  }
  return out
}

function asMetadata(origin) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp'],
  }
}

function safeRedirectUri(uri) {
  try {
    const u = new URL(uri)
    const p = u.protocol.toLowerCase()
    if (['javascript:', 'data:', 'vbscript:', 'file:'].includes(p)) return false
    if (p === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return false
    return true
  } catch {
    return false
  }
}

function loginPage({ p, error }) {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource', 'response_type']
    .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(p[k] || '')}">`)
    .join('\n')
  let host = ''
  try {
    host = new URL(p.redirect_uri).host
  } catch {
    /* ignore */
  }
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Orchid Chemicals — MCP Login</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:linear-gradient(135deg,#ecfdf5,#f8fafc);color:#0f172a;padding:16px}
  .card{width:100%;max-width:400px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 10px 30px rgba(2,6,23,.08);padding:28px}
  h1{font-size:20px;margin:0 0 6px}
  p{margin:0 0 18px;color:#475569;font-size:14px;line-height:1.6}
  .client{background:#f1f5f9;border-radius:8px;padding:8px 10px;font-size:13px;color:#334155;margin-bottom:18px;direction:ltr;text-align:left;word-break:break-all}
  label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
  input[type=password]{width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px;direction:ltr}
  input[type=password]:focus{outline:none;border-color:#059669;box-shadow:0 0 0 3px #a7f3d0}
  button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:10px;background:#059669;color:#fff;font-size:16px;font-weight:600;cursor:pointer}
  button:hover{background:#047857}
  .err{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;border-radius:8px;padding:10px;font-size:14px;margin-bottom:14px}
  .logo{font-weight:800;color:#047857;letter-spacing:.5px;margin-bottom:14px}
</style>
</head>
<body>
  <form class="card" method="POST" action="/api/oauth/authorize" autocomplete="off">
    <div class="logo">ORCHID CHEMICALS · MCP</div>
    <h1>تأكيد الاتصال بالـ MCP</h1>
    <p>تطبيق يطلب صلاحية كاملة للتحكم في محتوى الموقع (المنتجات، الخدمات، معلومات التواصل…). أدخل كلمة السر للموافقة.</p>
    ${host ? `<div class="client">${escapeHtml(host)}</div>` : ''}
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    ${hidden}
    <label for="pw">كلمة السر</label>
    <input id="pw" type="password" name="password" required autofocus>
    <button type="submit">سماح بالاتصال</button>
  </form>
</body>
</html>`
}

function redirectWith(res, redirectUri, q) {
  const u = new URL(redirectUri)
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v)
  res.setHeader('Cache-Control', 'no-store')
  res.statusCode = 302
  res.setHeader('Location', u.toString())
  res.end()
}

function dbMissing(err) {
  const m = String((err && err.message) || '')
  return /Could not find the function|schema cache|does not exist/i.test(m)
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()

  const action = String((req.query && req.query.action) || '').replace(/\/+$/, '')
  const origin = getOrigin(req)

  try {
    // ---------------- metadata ----------------
    if (action === 'protected-resource') {
      const rpath = String((req.query && req.query.rpath) || 'mcp').replace(/^\/+/, '')
      return json(res, 200, {
        resource: `${origin}/${rpath || 'mcp'}`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: ['mcp'],
        resource_name: 'Orchid Chemicals MCP',
      })
    }
    if (action === 'authorization-server') {
      return json(res, 200, asMetadata(origin))
    }

    // ---------------- dynamic client registration ----------------
    if (action === 'register') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' })
      const p = await params(req)
      const redirectUris = Array.isArray(p.redirect_uris) ? p.redirect_uris.map(String) : []
      if (redirectUris.some((u) => !safeRedirectUri(u))) {
        return json(res, 400, { error: 'invalid_redirect_uri' })
      }
      return json(res, 201, {
        client_id: `mcp_${randomBytes(12).toString('hex')}`,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: p.client_name || 'MCP Client',
        redirect_uris: redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      })
    }

    // ---------------- authorize (password page) ----------------
    if (action === 'authorize') {
      const p = await params(req)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Frame-Options', 'DENY')

      if (!p.redirect_uri || !safeRedirectUri(p.redirect_uri)) {
        return res.status(400).send('<h3>invalid redirect_uri</h3>')
      }
      if (p.response_type && p.response_type !== 'code') {
        return redirectWith(res, p.redirect_uri, { error: 'unsupported_response_type', state: p.state })
      }
      if (!p.code_challenge || (p.code_challenge_method && p.code_challenge_method !== 'S256')) {
        return redirectWith(res, p.redirect_uri, {
          error: 'invalid_request',
          error_description: 'PKCE S256 code_challenge is required',
          state: p.state,
        })
      }

      if (req.method === 'GET') return res.status(200).send(loginPage({ p }))

      // POST: verify password inside the DB
      let code = null
      try {
        code = await rpc('mcp_authorize', {
          p_password: String(p.password || ''),
          p_client_id: String(p.client_id || ''),
          p_redirect_uri: String(p.redirect_uri),
          p_code_challenge: String(p.code_challenge),
          p_scope: p.scope ? String(p.scope) : null,
        })
      } catch (err) {
        if (/too_many_attempts/.test(String(err.message))) {
          return res.status(429).send(loginPage({ p, error: 'محاولات كثيرة خاطئة. حاول بعد 15 دقيقة.' }))
        }
        if (dbMissing(err)) {
          return res.status(500).send(loginPage({ p, error: 'قاعدة البيانات غير مُجهزة: شغّل ملف sql/mcp_setup.sql في Supabase أولاً.' }))
        }
        throw err
      }
      if (!code) {
        return res.status(401).send(loginPage({ p, error: 'كلمة السر غير صحيحة' }))
      }
      return redirectWith(res, p.redirect_uri, { code, state: p.state })
    }

    // ---------------- token ----------------
    if (action === 'token') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' })
      const p = await params(req)
      try {
        if (p.grant_type === 'authorization_code') {
          const tokens = await rpc('mcp_exchange_code', {
            p_code: String(p.code || ''),
            p_code_verifier: String(p.code_verifier || ''),
            p_redirect_uri: p.redirect_uri ? String(p.redirect_uri) : null,
            p_client_id: p.client_id ? String(p.client_id) : null,
          })
          return json(res, 200, tokens)
        }
        if (p.grant_type === 'refresh_token') {
          const tokens = await rpc('mcp_refresh_token', { p_refresh_token: String(p.refresh_token || '') })
          return json(res, 200, tokens)
        }
        return json(res, 400, { error: 'unsupported_grant_type' })
      } catch (err) {
        if (/invalid_grant/.test(String(err.message))) return json(res, 400, { error: 'invalid_grant' })
        throw err
      }
    }

    // ---------------- revoke (best effort, RFC 7009 says always 200) ----------------
    if (action === 'revoke') {
      return json(res, 200, {})
    }

    return json(res, 404, { error: 'not_found' })
  } catch (err) {
    return json(res, 500, { error: 'server_error', error_description: String((err && err.message) || err) })
  }
}
