// Orchid Chemicals MCP server — Streamable HTTP transport (stateless, JSON responses).
// URL: https://www.orchidchemi.com/mcp   (OAuth login with password, see api/oauth/[action].js)

import { rpc, getOrigin, readBody } from './_lib/db.js'
import { tools, toolsByName } from './_lib/tools.js'

const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const SERVER_INFO = { name: 'orchid-chemicals', title: 'Orchid Chemicals Website', version: '1.0.0' }
const INSTRUCTIONS = `Full admin control of the Orchid Chemicals website (https://www.orchidchemi.com).
Start with get_site_overview.
- Products: list_products, get_product, create_product, update_product, bulk_update_products, delete_product, bulk_delete_products, list_product_categories, product images tools.
- Services: list_services, get_service, create_service, update_service, delete_service, reorder_services.
- Contact info (phone, WhatsApp, email, address, working hours): get_site_settings, update_site_settings, set_setting, delete_setting.
- Social media pages: list_social_links, create_social_link, update_social_link, delete_social_link.
- Partners, contact-form messages, analytics, images upload (upload_image), dashboard admins.
- Anything else: db_select / db_insert / db_update / db_delete on any website table.
Deletes require confirm=true. Arabic + English fields exist for most content (_ar / _en).`

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, mcp-protocol-version, Last-Event-ID')
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate')
}

function unauthorized(req, res) {
  const origin = getOrigin(req)
  const ep = String((req.query && req.query.ep) || '') === 'mcp' ? 'mcp' : 'api/mcp'
  res.setHeader(
    'WWW-Authenticate',
    `Bearer realm="orchid-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource/${ep}"`,
  )
  res.setHeader('Content-Type', 'application/json')
  res.status(401).send(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized' }, id: null }))
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result })
const fail = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } })

async function handleMessage(msg, ctx) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return fail(msg && msg.id !== undefined ? msg.id : null, -32600, 'Invalid Request')
  }
  const { id, method, params = {} } = msg
  const isNotification = id === undefined || id === null

  if (method.startsWith('notifications/')) return null

  switch (method) {
    case 'initialize': {
      const requested = params.protocolVersion
      const protocolVersion = SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0]
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, {
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            readOnlyHint: /^(get_|list_|db_select)/.test(t.name),
            destructiveHint: /delete|revoke/.test(t.name),
          },
        })),
      })
    case 'tools/call': {
      const tool = toolsByName[params.name]
      if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`)
      try {
        const result = await tool.handler(params.arguments || {}, ctx)
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2)
        return ok(id, { content: [{ type: 'text', text }] })
      } catch (err) {
        const details = err && err.details ? `\n${JSON.stringify(err.details)}` : ''
        return ok(id, { content: [{ type: 'text', text: `Error: ${(err && err.message) || err}${details}` }], isError: true })
      }
    }
    case 'resources/list':
      return ok(id, { resources: [] })
    case 'resources/templates/list':
      return ok(id, { resourceTemplates: [] })
    case 'prompts/list':
      return ok(id, { prompts: [] })
    default:
      return isNotification ? null : fail(id, -32601, `Method not found: ${method}`)
  }
}

export default async function handler(req, res) {
  cors(res)
  if (req.method === 'OPTIONS') return res.status(204).end()

  // ---- auth ----
  const auth = String(req.headers.authorization || '')
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
  if (!token) return unauthorized(req, res)
  let valid = false
  try {
    valid = await rpc('mcp_check_token', { p_token: token })
  } catch {
    valid = false
  }
  if (valid !== true) return unauthorized(req, res)

  if (req.method === 'GET') {
    // no server-initiated stream in this stateless server
    res.setHeader('Allow', 'POST, DELETE, OPTIONS')
    return res.status(405).send('Method Not Allowed')
  }
  if (req.method === 'DELETE') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed')

  let payload = await readBody(req)
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch {
      res.setHeader('Content-Type', 'application/json')
      return res.status(400).send(JSON.stringify(fail(null, -32700, 'Parse error')))
    }
  }

  const ctx = { token, req }
  const batch = Array.isArray(payload)
  const messages = batch ? payload : [payload]
  const responses = (await Promise.all(messages.map((m) => handleMessage(m, ctx)))).filter(Boolean)

  if (responses.length === 0) return res.status(202).end()
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).send(JSON.stringify(batch ? responses : responses[0]))
}
