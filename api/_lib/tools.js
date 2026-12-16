// All MCP tools for the Orchid Chemicals website.
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { rest, rpc, uploadToStorage, deleteFromStorage, listStorage, SUPABASE_URL } from './db.js'

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const q = (obj) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p.append(k, String(v))
  return p
}
// PostgREST value quoting for or=(...) filters
const quote = (v) => `"${String(v).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
const like = (v) => quote(`*${v}*`)
const lim = (n, d = 50, max = 1000) => Math.min(Math.max(Number(n) || d, 1), max)
const off = (n) => Math.max(Number(n) || 0, 0)

function requireId(id, name = 'id') {
  if (id === undefined || id === null || id === '') throw new Error(`${name} is required`)
  return id
}
function pick(obj, keys) {
  const out = {}
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k]
  return out
}
function omit(obj, keys) {
  const out = { ...(obj || {}) }
  for (const k of keys) delete out[k]
  return out
}
function one(rows, what) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${what} not found`)
  return rows[0]
}

const S = {
  str: (description) => ({ type: 'string', description }),
  int: (description) => ({ type: 'integer', description }),
  num: (description) => ({ type: 'number', description }),
  bool: (description) => ({ type: 'boolean', description }),
  arr: (description, items = { type: 'string' }) => ({ type: 'array', items, description }),
  obj: (description, properties = {}, extra = {}) => ({ type: 'object', description, properties, ...extra }),
  idOf: (what) => ({ type: ['integer', 'string'], description: `${what} id` }),
}
const schema = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false })

// ---------------------------------------------------------------------------
// field definitions
// ---------------------------------------------------------------------------
const PRODUCT_FIELDS = {
  name: S.str('Product name (required on create)'),
  category: S.str('Category / catalog code (required on create)'),
  description: S.str('Description (Arabic or English)'),
  origin: S.str('Origin / brand / manufacturer'),
  purity: S.str('Purity, e.g. "99%"'),
  cas: S.str('CAS number'),
  card_image_url: S.str('Main card image URL (use upload_image first to get one)'),
  seo_keywords: S.arr('SEO keywords'),
}

const SERVICE_FIELDS = {
  title_en: S.str('Title in English (required on create)'),
  title_ar: S.str('Title in Arabic'),
  description_en: S.str('Short description in English'),
  description_ar: S.str('Short description in Arabic'),
  details_en: S.str('Long details in English (service detail page)'),
  details_ar: S.str('Long details in Arabic (service detail page)'),
  features_en: S.arr('Feature bullet points in English'),
  features_ar: S.arr('Feature bullet points in Arabic'),
  icon: S.str('Lucide icon name: Beaker, TestTube, BarChart3, Microscope, Dna, Building2, Wrench, FlaskConical, Atom, Truck, ShieldCheck, Package, Settings …'),
  image_url: S.str('Optional image URL'),
  slug: S.str('URL-friendly unique slug'),
  sort_order: S.int('Display order (smaller first)'),
  is_active: S.bool('Show on the website'),
}

const PARTNER_FIELDS = {
  name: S.str('Partner name (required on create)'),
  name_ar: S.str('Arabic name'),
  logo_url: S.str('Logo URL (use upload_image with bucket "partners")'),
  website_url: S.str('Website URL'),
  description: S.str('English description'),
  description_ar: S.str('Arabic description'),
  priority: S.int('Order priority (smaller first)'),
  is_active: S.bool('Show on the website'),
}

const SOCIAL_FIELDS = {
  platform: S.str('facebook | instagram | linkedin | twitter | x | youtube | tiktok | telegram | whatsapp | website | other (required on create)'),
  label: S.str('Display label, e.g. "Facebook"'),
  url: S.str('Full URL of the page (required on create)'),
  sort_order: S.int('Display order'),
  is_active: S.bool('Show on the website'),
}

const SETTINGS_DOC = `Known keys used by the website:
phone, whatsapp_number (digits, intl format e.g. 201104620984), email,
phone_note_ar/en, email_note_ar/en,
address_ar/en, address_line2_ar/en, footer_address_ar/en, map_url,
working_hours_ar/en, working_hours_note_ar/en,
whatsapp_message_ar/en (default WhatsApp message).
You may also add any new custom key.`

const TABLES = [
  'products',
  'product_images',
  'services',
  'site_settings',
  'social_links',
  'partners',
  'contacts',
  'admins',
  'page_views',
  'product_views',
  'product_view_stats',
  'path_view_stats',
]

// ---------------------------------------------------------------------------
// tools
// ---------------------------------------------------------------------------
export const tools = [
  // ======================= OVERVIEW =======================
  {
    name: 'get_site_overview',
    description:
      'Get a full snapshot of the website: counts of products/services/partners/messages, contact info & settings, social links, and the list of available tables. Good first call.',
    inputSchema: schema(),
    async handler() {
      const count = async (t) => (await rest('GET', t, { query: 'select=*&limit=1', count: 'exact' })).total
      const safe = async (fn, fb = null) => {
        try {
          return await fn()
        } catch (e) {
          return fb ?? { error: e.message }
        }
      }
      const [products, services, partners, contacts, settings, socials] = await Promise.all([
        safe(() => count('products')),
        safe(() => count('services')),
        safe(() => count('partners')),
        safe(() => count('contacts')),
        safe(() => rest('GET', 'site_settings', { query: 'select=key,value&order=key.asc' })),
        safe(() => rest('GET', 'social_links', { query: 'select=*&order=sort_order.asc' })),
      ])
      return {
        website: 'https://www.orchidchemi.com',
        counts: { products, services, partners, contact_messages: contacts },
        settings: Array.isArray(settings) ? Object.fromEntries(settings.map((s) => [s.key, s.value])) : settings,
        social_links: socials,
        tables: TABLES,
      }
    },
  },

  // ======================= PRODUCTS =======================
  {
    name: 'list_products',
    description: 'List / search products. Search matches name, category, CAS, origin, description.',
    inputSchema: schema({
      search: S.str('Free-text search'),
      category: S.str('Exact category filter'),
      origin: S.str('Origin filter (partial match)'),
      order_by: S.str('Column to order by (default created_at)'),
      ascending: S.bool('Ascending order (default false)'),
      limit: S.int('Max rows (default 50, max 1000)'),
      offset: S.int('Offset for paging'),
      fields: S.str('Comma separated columns (default *)'),
    }),
    async handler(a) {
      const p = q({
        select: a.fields || '*',
        order: `${a.order_by || 'created_at'}.${a.ascending ? 'asc' : 'desc'}`,
        limit: lim(a.limit),
        offset: off(a.offset),
      })
      if (a.search) {
        const s = like(a.search)
        p.append('or', `(name.ilike.${s},category.ilike.${s},cas.ilike.${s},origin.ilike.${s},description.ilike.${s})`)
      }
      if (a.category) p.append('category', `eq.${a.category}`)
      if (a.origin) p.append('origin', `ilike.*${a.origin}*`)
      const { data, total } = await rest('GET', 'products', { query: p, count: 'exact' })
      return { total, count: data.length, products: data }
    },
  },
  {
    name: 'get_product',
    description: 'Get one product with all its images and view stats.',
    inputSchema: schema({ id: S.idOf('Product') }, ['id']),
    async handler(a) {
      const id = requireId(a.id)
      const product = one(await rest('GET', 'products', { query: q({ select: '*', id: `eq.${id}` }) }), 'product')
      const [images, stats] = await Promise.all([
        rest('GET', 'product_images', { query: q({ select: '*', product_id: `eq.${id}`, order: 'is_primary.desc,sort_order.asc,created_at.asc' }) }),
        rest('GET', 'product_view_stats', { query: q({ select: '*', product_id: `eq.${id}` }) }).catch(() => []),
      ])
      return { ...product, images, view_stats: stats[0] || null, url: `https://www.orchidchemi.com/products/${id}` }
    },
  },
  {
    name: 'list_product_categories',
    description: 'List all distinct product categories with product counts.',
    inputSchema: schema(),
    async handler() {
      const rows = await rest('GET', 'products', { query: 'select=category&limit=10000' })
      const m = {}
      for (const r of rows) m[r.category || ''] = (m[r.category || ''] || 0) + 1
      return Object.entries(m)
        .map(([category, count]) => ({ category, count }))
        .sort((x, y) => y.count - x.count)
    },
  },
  {
    name: 'create_product',
    description: 'Create a new product. Optionally pass image_urls to attach gallery images (first becomes primary).',
    inputSchema: {
      type: 'object',
      properties: { ...PRODUCT_FIELDS, image_urls: S.arr('Gallery image URLs to attach') },
      required: ['name', 'category'],
      additionalProperties: true,
    },
    async handler(a) {
      const body = omit(a, ['image_urls', 'id'])
      const product = one(await rest('POST', 'products', { body, prefer: 'return=representation' }), 'product')
      let images = []
      if (Array.isArray(a.image_urls) && a.image_urls.length) {
        images = await rest('POST', 'product_images', {
          body: a.image_urls.map((url, i) => ({ product_id: product.id, url, sort_order: i, is_primary: i === 0 })),
          prefer: 'return=representation',
        })
      }
      return { ...product, images }
    },
  },
  {
    name: 'update_product',
    description: 'Update a product. Only the fields you pass are changed.',
    inputSchema: {
      type: 'object',
      properties: { id: S.idOf('Product'), ...PRODUCT_FIELDS },
      required: ['id'],
      additionalProperties: true,
    },
    async handler(a) {
      const id = requireId(a.id)
      const body = omit(a, ['id'])
      if (!Object.keys(body).length) throw new Error('nothing to update')
      return one(await rest('PATCH', 'products', { query: q({ id: `eq.${id}` }), body, prefer: 'return=representation' }), 'product')
    },
  },
  {
    name: 'bulk_update_products',
    description: 'Apply the same changes to many products at once.',
    inputSchema: schema({ ids: S.arr('Product ids', { type: ['integer', 'string'] }), changes: S.obj('Fields to set', PRODUCT_FIELDS, { additionalProperties: true }) }, ['ids', 'changes']),
    async handler(a) {
      if (!a.ids?.length) throw new Error('ids required')
      return rest('PATCH', 'products', { query: q({ id: `in.(${a.ids.join(',')})` }), body: a.changes, prefer: 'return=representation' })
    },
  },
  {
    name: 'delete_product',
    description: 'Permanently delete a product (and its gallery images rows). Requires confirm=true.',
    inputSchema: schema({ id: S.idOf('Product'), confirm: S.bool('Must be true') }, ['id', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const id = requireId(a.id)
      await rest('DELETE', 'product_images', { query: q({ product_id: `eq.${id}` }) })
      try {
        const rows = await rest('DELETE', 'products', { query: q({ id: `eq.${id}` }), prefer: 'return=representation' })
        return { deleted: rows.length, product: rows[0] || null }
      } catch (e) {
        // analytics rows may reference the product
        await rest('DELETE', 'product_view_stats', { query: q({ product_id: `eq.${id}` }) }).catch(() => {})
        await rest('DELETE', 'product_views', { query: q({ product_id: `eq.${id}` }) }).catch(() => {})
        const rows = await rest('DELETE', 'products', { query: q({ id: `eq.${id}` }), prefer: 'return=representation' })
        return { deleted: rows.length, product: rows[0] || null, note: `retried after: ${e.message}` }
      }
    },
  },
  {
    name: 'bulk_delete_products',
    description: 'Permanently delete many products. Requires confirm=true.',
    inputSchema: schema({ ids: S.arr('Product ids', { type: ['integer', 'string'] }), confirm: S.bool('Must be true') }, ['ids', 'confirm']),
    async handler(a, ctx) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const del = tools.find((t) => t.name === 'delete_product')
      const results = []
      for (const id of a.ids || []) {
        try {
          results.push({ id, ...(await del.handler({ id, confirm: true }, ctx)) })
        } catch (e) {
          results.push({ id, error: e.message })
        }
      }
      return results
    },
  },

  // ======================= PRODUCT IMAGES =======================
  {
    name: 'list_product_images',
    description: 'List gallery images of a product.',
    inputSchema: schema({ product_id: S.idOf('Product') }, ['product_id']),
    async handler(a) {
      return rest('GET', 'product_images', { query: q({ select: '*', product_id: `eq.${requireId(a.product_id, 'product_id')}`, order: 'is_primary.desc,sort_order.asc,created_at.asc' }) })
    },
  },
  {
    name: 'add_product_images',
    description: 'Attach one or more image URLs to a product gallery.',
    inputSchema: schema({ product_id: S.idOf('Product'), urls: S.arr('Image URLs'), make_first_primary: S.bool('Make the first new image the primary image') }, ['product_id', 'urls']),
    async handler(a) {
      const pid = requireId(a.product_id, 'product_id')
      const existing = await rest('GET', 'product_images', { query: q({ select: 'id', product_id: `eq.${pid}` }) })
      if (a.make_first_primary) await rest('PATCH', 'product_images', { query: q({ product_id: `eq.${pid}` }), body: { is_primary: false } })
      return rest('POST', 'product_images', {
        body: a.urls.map((url, i) => ({ product_id: Number(pid), url, sort_order: existing.length + i, is_primary: !!a.make_first_primary && i === 0 })),
        prefer: 'return=representation',
      })
    },
  },
  {
    name: 'update_product_image',
    description: 'Update a gallery image (url, sort_order, is_primary).',
    inputSchema: schema({ id: S.idOf('Image'), url: S.str('New URL'), sort_order: S.int('Order'), is_primary: S.bool('Primary image') }, ['id']),
    async handler(a) {
      const id = requireId(a.id)
      const img = one(await rest('GET', 'product_images', { query: q({ select: '*', id: `eq.${id}` }) }), 'image')
      if (a.is_primary === true) await rest('PATCH', 'product_images', { query: q({ product_id: `eq.${img.product_id}` }), body: { is_primary: false } })
      return one(await rest('PATCH', 'product_images', { query: q({ id: `eq.${id}` }), body: pick(a, ['url', 'sort_order', 'is_primary']), prefer: 'return=representation' }), 'image')
    },
  },
  {
    name: 'delete_product_image',
    description: 'Remove an image from a product gallery.',
    inputSchema: schema({ id: S.idOf('Image') }, ['id']),
    async handler(a) {
      const rows = await rest('DELETE', 'product_images', { query: q({ id: `eq.${requireId(a.id)}` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= SERVICES =======================
  {
    name: 'list_services',
    description: 'List all services shown on the Services page.',
    inputSchema: schema({ include_inactive: S.bool('Include hidden services (default true)') }),
    async handler(a) {
      const p = q({ select: '*', order: 'sort_order.asc,id.asc' })
      if (a.include_inactive === false) p.append('is_active', 'eq.true')
      return rest('GET', 'services', { query: p })
    },
  },
  {
    name: 'get_service',
    description: 'Get one service by id or slug.',
    inputSchema: schema({ id: S.idOf('Service'), slug: S.str('Service slug') }),
    async handler(a) {
      const p = q({ select: '*' })
      if (a.id) p.append('id', `eq.${a.id}`)
      else if (a.slug) p.append('slug', `eq.${a.slug}`)
      else throw new Error('id or slug required')
      return one(await rest('GET', 'services', { query: p }), 'service')
    },
  },
  {
    name: 'create_service',
    description: 'Create a new service.',
    inputSchema: { type: 'object', properties: SERVICE_FIELDS, required: ['title_en'], additionalProperties: true },
    async handler(a) {
      const body = omit(a, ['id'])
      if (body.sort_order === undefined) {
        const last = await rest('GET', 'services', { query: 'select=sort_order&order=sort_order.desc&limit=1' })
        body.sort_order = (last[0]?.sort_order || 0) + 1
      }
      return one(await rest('POST', 'services', { body, prefer: 'return=representation' }), 'service')
    },
  },
  {
    name: 'update_service',
    description: 'Update a service. Only passed fields change.',
    inputSchema: { type: 'object', properties: { id: S.idOf('Service'), ...SERVICE_FIELDS }, required: ['id'], additionalProperties: true },
    async handler(a) {
      const id = requireId(a.id)
      const body = { ...omit(a, ['id']), updated_at: new Date().toISOString() }
      return one(await rest('PATCH', 'services', { query: q({ id: `eq.${id}` }), body, prefer: 'return=representation' }), 'service')
    },
  },
  {
    name: 'delete_service',
    description: 'Permanently delete a service. Requires confirm=true. (To just hide it use update_service is_active=false.)',
    inputSchema: schema({ id: S.idOf('Service'), confirm: S.bool('Must be true') }, ['id', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const rows = await rest('DELETE', 'services', { query: q({ id: `eq.${requireId(a.id)}` }), prefer: 'return=representation' })
      return { deleted: rows.length, service: rows[0] || null }
    },
  },
  {
    name: 'reorder_services',
    description: 'Set the display order of services. Pass the full list of service ids in the new order.',
    inputSchema: schema({ ids: S.arr('Service ids in display order', { type: ['integer', 'string'] }) }, ['ids']),
    async handler(a) {
      for (let i = 0; i < a.ids.length; i++) {
        await rest('PATCH', 'services', { query: q({ id: `eq.${a.ids[i]}` }), body: { sort_order: i + 1 } })
      }
      return rest('GET', 'services', { query: 'select=id,title_en,title_ar,sort_order&order=sort_order.asc' })
    },
  },

  // ======================= CONTACT INFO / SITE SETTINGS =======================
  {
    name: 'get_site_settings',
    description: `Read all site settings (contact info, phone, WhatsApp, email, address, working hours …).\n${SETTINGS_DOC}`,
    inputSchema: schema({ with_descriptions: S.bool('Return full rows with descriptions') }),
    async handler(a) {
      const rows = await rest('GET', 'site_settings', { query: 'select=*&order=key.asc' })
      return a.with_descriptions ? rows : Object.fromEntries(rows.map((r) => [r.key, r.value]))
    },
  },
  {
    name: 'get_setting',
    description: 'Read a single site setting by key.',
    inputSchema: schema({ key: S.str('Setting key') }, ['key']),
    async handler(a) {
      return one(await rest('GET', 'site_settings', { query: q({ select: '*', key: `eq.${a.key}` }) }), 'setting')
    },
  },
  {
    name: 'update_site_settings',
    description: `Create or update one or more site settings at once (upsert). Pass an object of key → value. Values can be strings, numbers, booleans, arrays or objects.\n${SETTINGS_DOC}`,
    inputSchema: schema({ settings: { type: 'object', description: 'key → value', additionalProperties: true } }, ['settings']),
    async handler(a) {
      const now = new Date().toISOString()
      const rows = Object.entries(a.settings || {}).map(([key, value]) => ({ key, value, updated_at: now }))
      if (!rows.length) throw new Error('settings is empty')
      return rest('POST', 'site_settings', { query: 'on_conflict=key', body: rows, prefer: 'resolution=merge-duplicates,return=representation' })
    },
  },
  {
    name: 'set_setting',
    description: 'Create or update one site setting (with optional description).',
    inputSchema: schema({ key: S.str('Setting key'), value: { description: 'Any JSON value' }, description: S.str('What this setting is for') }, ['key', 'value']),
    async handler(a) {
      const row = { key: a.key, value: a.value, updated_at: new Date().toISOString() }
      if (a.description !== undefined) row.description = a.description
      return one(await rest('POST', 'site_settings', { query: 'on_conflict=key', body: [row], prefer: 'resolution=merge-duplicates,return=representation' }), 'setting')
    },
  },
  {
    name: 'delete_setting',
    description: 'Delete a site setting (the website falls back to its built-in default for known keys).',
    inputSchema: schema({ key: S.str('Setting key') }, ['key']),
    async handler(a) {
      const rows = await rest('DELETE', 'site_settings', { query: q({ key: `eq.${a.key}` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= SOCIAL LINKS =======================
  {
    name: 'list_social_links',
    description: 'List social media pages shown on the website (header menu, footer, contact page).',
    inputSchema: schema(),
    async handler() {
      return rest('GET', 'social_links', { query: 'select=*&order=sort_order.asc,id.asc' })
    },
  },
  {
    name: 'create_social_link',
    description: 'Add a new social media page.',
    inputSchema: { type: 'object', properties: SOCIAL_FIELDS, required: ['platform', 'url'], additionalProperties: false },
    async handler(a) {
      const body = { ...a }
      if (!body.label) body.label = a.platform.charAt(0).toUpperCase() + a.platform.slice(1)
      if (body.sort_order === undefined) {
        const last = await rest('GET', 'social_links', { query: 'select=sort_order&order=sort_order.desc&limit=1' })
        body.sort_order = (last[0]?.sort_order || 0) + 1
      }
      return one(await rest('POST', 'social_links', { body, prefer: 'return=representation' }), 'social link')
    },
  },
  {
    name: 'update_social_link',
    description: 'Update a social media page.',
    inputSchema: { type: 'object', properties: { id: S.idOf('Social link'), ...SOCIAL_FIELDS }, required: ['id'], additionalProperties: false },
    async handler(a) {
      return one(await rest('PATCH', 'social_links', { query: q({ id: `eq.${requireId(a.id)}` }), body: omit(a, ['id']), prefer: 'return=representation' }), 'social link')
    },
  },
  {
    name: 'delete_social_link',
    description: 'Delete a social media page.',
    inputSchema: schema({ id: S.idOf('Social link') }, ['id']),
    async handler(a) {
      const rows = await rest('DELETE', 'social_links', { query: q({ id: `eq.${requireId(a.id)}` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= PARTNERS =======================
  {
    name: 'list_partners',
    description: 'List partners / suppliers shown on the website.',
    inputSchema: schema({ only_active: S.bool('Only active partners') }),
    async handler(a) {
      const p = q({ select: '*', order: 'priority.asc,id.asc' })
      if (a.only_active) p.append('is_active', 'eq.true')
      return rest('GET', 'partners', { query: p })
    },
  },
  {
    name: 'get_partner',
    description: 'Get a partner by id.',
    inputSchema: schema({ id: S.idOf('Partner') }, ['id']),
    async handler(a) {
      return one(await rest('GET', 'partners', { query: q({ select: '*', id: `eq.${requireId(a.id)}` }) }), 'partner')
    },
  },
  {
    name: 'create_partner',
    description: 'Add a new partner.',
    inputSchema: { type: 'object', properties: PARTNER_FIELDS, required: ['name'], additionalProperties: true },
    async handler(a) {
      return one(await rest('POST', 'partners', { body: omit(a, ['id']), prefer: 'return=representation' }), 'partner')
    },
  },
  {
    name: 'update_partner',
    description: 'Update a partner.',
    inputSchema: { type: 'object', properties: { id: S.idOf('Partner'), ...PARTNER_FIELDS }, required: ['id'], additionalProperties: true },
    async handler(a) {
      return one(await rest('PATCH', 'partners', { query: q({ id: `eq.${requireId(a.id)}` }), body: omit(a, ['id']), prefer: 'return=representation' }), 'partner')
    },
  },
  {
    name: 'delete_partner',
    description: 'Permanently delete a partner. Requires confirm=true.',
    inputSchema: schema({ id: S.idOf('Partner'), confirm: S.bool('Must be true') }, ['id', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const rows = await rest('DELETE', 'partners', { query: q({ id: `eq.${requireId(a.id)}` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= CONTACT MESSAGES =======================
  {
    name: 'list_contact_messages',
    description: 'List messages sent from the website contact form (newest first).',
    inputSchema: schema({ search: S.str('Search name/email/phone/subject/message'), since: S.str('ISO date, only messages after it'), limit: S.int('Max rows'), offset: S.int('Offset') }),
    async handler(a) {
      const p = q({ select: '*', order: 'created_at.desc', limit: lim(a.limit), offset: off(a.offset) })
      if (a.search) {
        const s = like(a.search)
        p.append('or', `(name.ilike.${s},email.ilike.${s},phone.ilike.${s},subject.ilike.${s},message.ilike.${s})`)
      }
      if (a.since) p.append('created_at', `gte.${a.since}`)
      const { data, total } = await rest('GET', 'contacts', { query: p, count: 'exact' })
      return { total, messages: data }
    },
  },
  {
    name: 'get_contact_message',
    description: 'Read one contact message.',
    inputSchema: schema({ id: S.idOf('Message') }, ['id']),
    async handler(a) {
      return one(await rest('GET', 'contacts', { query: q({ select: '*', id: `eq.${requireId(a.id)}` }) }), 'message')
    },
  },
  {
    name: 'update_contact_message',
    description: 'Edit a stored contact message.',
    inputSchema: schema({ id: S.idOf('Message'), name: S.str(''), email: S.str(''), phone: S.str(''), subject: S.str(''), message: S.str('') }, ['id']),
    async handler(a) {
      return one(await rest('PATCH', 'contacts', { query: q({ id: `eq.${requireId(a.id)}` }), body: omit(a, ['id']), prefer: 'return=representation' }), 'message')
    },
  },
  {
    name: 'delete_contact_messages',
    description: 'Delete one or more contact messages. Requires confirm=true.',
    inputSchema: schema({ ids: S.arr('Message ids', { type: ['integer', 'string'] }), confirm: S.bool('Must be true') }, ['ids', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const rows = await rest('DELETE', 'contacts', { query: q({ id: `in.(${a.ids.join(',')})` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= ANALYTICS =======================
  {
    name: 'get_analytics',
    description: 'Website analytics for a recent period: KPIs, page view counts, top referrers, countries/timezones.',
    inputSchema: schema({ since: S.str('Postgres interval looking back from now, e.g. "24 hours", "7 days", "30 days" (default), "1 year"') }),
    async handler(a) {
      const since = a.since || '30 days'
      const safe = (p) => p.catch((e) => ({ error: e.message }))
      const [kpis, pages, referrers, geo] = await Promise.all([
        safe(rpc('rpc_overview_kpis', { since })),
        safe(rpc('rpc_page_view_counts', { since })),
        safe(rpc('rpc_top_referrers', { limit_count: 20, since })),
        safe(rpc('rpc_geo_counts', { since })),
      ])
      return { since, kpis, pages, referrers, geo }
    },
  },
  {
    name: 'get_visits_range',
    description: 'Visit KPIs between two dates.',
    inputSchema: schema({ start: S.str('ISO start'), end: S.str('ISO end') }, ['start', 'end']),
    async handler(a) {
      return rpc('rpc_visits_range_kpis', { start_ts: a.start, end_ts: a.end })
    },
  },
  {
    name: 'get_top_products',
    description: 'Most viewed products.',
    inputSchema: schema({ limit: S.int('Max rows (default 20)') }),
    async handler(a) {
      const stats = await rest('GET', 'product_view_stats', { query: q({ select: '*', order: 'total_views.desc', limit: lim(a.limit, 20) }) })
      if (!stats.length) return []
      const prods = await rest('GET', 'products', { query: q({ select: 'id,name,category', id: `in.(${stats.map((s) => s.product_id).join(',')})` }) })
      const byId = Object.fromEntries(prods.map((p) => [p.id, p]))
      return stats.map((s) => ({ ...s, product: byId[s.product_id] || null }))
    },
  },

  // ======================= MEDIA / STORAGE =======================
  {
    name: 'upload_image',
    description:
      'Upload an image to the website storage and get a public URL. Provide either base64 data or a source_url to copy from. Use the URL in card_image_url, add_product_images, partner logo_url, service image_url …',
    inputSchema: schema(
      {
        base64: S.str('Base64 file content (data: URL prefix allowed)'),
        source_url: S.str('Public URL of an image to copy into storage'),
        filename: S.str('File name, e.g. "photo.jpg"'),
        content_type: S.str('MIME type, e.g. image/jpeg'),
        bucket: { type: 'string', enum: ['products', 'partners'], description: 'Storage bucket (default products)' },
      },
      [],
    ),
    async handler(a) {
      let bytes
      let type = a.content_type
      if (a.base64) {
        let b64 = String(a.base64)
        const m = b64.match(/^data:([^;]+);base64,(.*)$/s)
        if (m) {
          type = type || m[1]
          b64 = m[2]
        }
        bytes = Buffer.from(b64, 'base64')
      } else if (a.source_url) {
        const r = await fetch(a.source_url)
        if (!r.ok) throw new Error(`could not download source_url (HTTP ${r.status})`)
        type = type || r.headers.get('content-type') || undefined
        bytes = Buffer.from(await r.arrayBuffer())
      } else throw new Error('base64 or source_url is required')
      if (bytes.length > 15 * 1024 * 1024) throw new Error('file too large (max 15MB)')
      const extFromType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' }
      const ext = (a.filename && a.filename.includes('.') ? a.filename.split('.').pop() : extFromType[String(type).split(';')[0]] || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `uploads/${Date.now()}_${randomBytes(5).toString('hex')}.${ext}`
      const url = await uploadToStorage(a.bucket || 'products', path, bytes, type || 'image/jpeg')
      return { url, bucket: a.bucket || 'products', path, size: bytes.length }
    },
  },
  {
    name: 'list_storage_files',
    description: 'List uploaded files in a storage bucket.',
    inputSchema: schema({ bucket: { type: 'string', enum: ['products', 'partners'] }, prefix: S.str('Folder prefix (default "uploads")'), limit: S.int('Max'), offset: S.int('Offset') }, ['bucket']),
    async handler(a) {
      const prefix = a.prefix ?? 'uploads'
      const files = await listStorage(a.bucket, prefix, lim(a.limit, 100), off(a.offset))
      return files.map((f) => ({ ...f, public_url: `${SUPABASE_URL}/storage/v1/object/public/${a.bucket}/${prefix ? `${prefix}/` : ''}${f.name}` }))
    },
  },
  {
    name: 'delete_storage_files',
    description: 'Delete files from storage. Pass paths like "uploads/123_abc.jpg". Requires confirm=true.',
    inputSchema: schema({ bucket: { type: 'string', enum: ['products', 'partners'] }, paths: S.arr('File paths'), confirm: S.bool('Must be true') }, ['bucket', 'paths', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      return deleteFromStorage(a.bucket, a.paths)
    },
  },

  // ======================= DASHBOARD ADMINS =======================
  {
    name: 'list_admins',
    description: 'List dashboard admin accounts (emails only).',
    inputSchema: schema(),
    async handler() {
      return rest('GET', 'admins', { query: 'select=id,email,created_at&order=id.asc' })
    },
  },
  {
    name: 'create_admin',
    description: 'Create a dashboard admin account.',
    inputSchema: schema({ email: S.str('Email'), password: S.str('Password') }, ['email', 'password']),
    async handler(a) {
      const rows = await rest('POST', 'admins', { body: { email: a.email, password: a.password }, prefer: 'return=representation' })
      return pick(one(rows, 'admin'), ['id', 'email', 'created_at'])
    },
  },
  {
    name: 'update_admin',
    description: 'Change a dashboard admin email and/or password.',
    inputSchema: schema({ id: S.idOf('Admin'), email: S.str('New email'), password: S.str('New password') }, ['id']),
    async handler(a) {
      const rows = await rest('PATCH', 'admins', { query: q({ id: `eq.${requireId(a.id)}` }), body: pick(a, ['email', 'password']), prefer: 'return=representation' })
      return pick(one(rows, 'admin'), ['id', 'email', 'created_at'])
    },
  },
  {
    name: 'delete_admin',
    description: 'Delete a dashboard admin. Requires confirm=true.',
    inputSchema: schema({ id: S.idOf('Admin'), confirm: S.bool('Must be true') }, ['id', 'confirm']),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      const rows = await rest('DELETE', 'admins', { query: q({ id: `eq.${requireId(a.id)}` }), prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= GENERIC DATABASE ACCESS =======================
  {
    name: 'db_select',
    description:
      `Generic read from any website table (${TABLES.join(', ')}). Filters use PostgREST syntax, e.g. {"id":"eq.5","name":"ilike.*acid*","created_at":"gte.2026-01-01"}.`,
    inputSchema: schema(
      {
        table: { type: 'string', enum: TABLES },
        select: S.str('Columns (default *)'),
        filters: { type: 'object', additionalProperties: { type: 'string' }, description: 'column → "op.value"' },
        or: S.str('PostgREST or filter, e.g. "(name.ilike.*x*,cas.eq.50-00-0)"'),
        order: S.str('e.g. "created_at.desc"'),
        limit: S.int('Max rows (default 100)'),
        offset: S.int('Offset'),
      },
      ['table'],
    ),
    async handler(a) {
      if (!TABLES.includes(a.table)) throw new Error('unknown table')
      const p = q({ select: a.select || '*', order: a.order, limit: lim(a.limit, 100), offset: off(a.offset), or: a.or })
      for (const [k, v] of Object.entries(a.filters || {})) p.append(k, v)
      const { data, total } = await rest('GET', a.table, { query: p, count: 'exact' })
      if (a.table === 'admins') data.forEach((r) => delete r.password)
      return { total, rows: data }
    },
  },
  {
    name: 'db_insert',
    description: `Generic insert (or upsert) into any website table (${TABLES.join(', ')}).`,
    inputSchema: schema(
      {
        table: { type: 'string', enum: TABLES },
        rows: { type: 'array', items: { type: 'object' }, description: 'Rows to insert' },
        upsert_on: S.str('Optional conflict column(s) for upsert, e.g. "key"'),
      },
      ['table', 'rows'],
    ),
    async handler(a) {
      if (!TABLES.includes(a.table)) throw new Error('unknown table')
      return rest('POST', a.table, {
        query: a.upsert_on ? q({ on_conflict: a.upsert_on }) : '',
        body: a.rows,
        prefer: a.upsert_on ? 'resolution=merge-duplicates,return=representation' : 'return=representation',
      })
    },
  },
  {
    name: 'db_update',
    description: 'Generic update on any website table. filters are required (PostgREST syntax) so you never update the whole table by accident.',
    inputSchema: schema(
      {
        table: { type: 'string', enum: TABLES },
        filters: { type: 'object', additionalProperties: { type: 'string' }, description: 'column → "op.value", e.g. {"id":"eq.5"}' },
        values: { type: 'object', description: 'Columns to set' },
      },
      ['table', 'filters', 'values'],
    ),
    async handler(a) {
      if (!TABLES.includes(a.table)) throw new Error('unknown table')
      if (!a.filters || !Object.keys(a.filters).length) throw new Error('filters required')
      const p = new URLSearchParams()
      for (const [k, v] of Object.entries(a.filters)) p.append(k, v)
      return rest('PATCH', a.table, { query: p, body: a.values, prefer: 'return=representation' })
    },
  },
  {
    name: 'db_delete',
    description: 'Generic delete on any website table. filters are required. Requires confirm=true.',
    inputSchema: schema(
      {
        table: { type: 'string', enum: TABLES },
        filters: { type: 'object', additionalProperties: { type: 'string' }, description: 'column → "op.value", e.g. {"id":"eq.5"}' },
        confirm: S.bool('Must be true'),
      },
      ['table', 'filters', 'confirm'],
    ),
    async handler(a) {
      if (a.confirm !== true) throw new Error('set confirm=true to delete')
      if (!TABLES.includes(a.table)) throw new Error('unknown table')
      if (!a.filters || !Object.keys(a.filters).length) throw new Error('filters required')
      const p = new URLSearchParams()
      for (const [k, v] of Object.entries(a.filters)) p.append(k, v)
      const rows = await rest('DELETE', a.table, { query: p, prefer: 'return=representation' })
      return { deleted: rows.length }
    },
  },

  // ======================= MCP SECURITY =======================
  {
    name: 'change_mcp_password',
    description: 'Change the password used on the MCP login page. Existing connections stay connected.',
    inputSchema: schema({ new_password: S.str('New password (min 8 chars)') }, ['new_password']),
    async handler(a, ctx) {
      await rpc('mcp_change_password', { p_token: ctx.token, p_new_password: a.new_password })
      return { ok: true }
    },
  },
  {
    name: 'revoke_all_mcp_sessions',
    description: 'Log out ALL connected MCP agents (including this one). Needs the current MCP password.',
    inputSchema: schema({ password: S.str('Current MCP password') }, ['password']),
    async handler(a) {
      const n = await rpc('mcp_revoke_all', { p_password: a.password })
      return { revoked: n }
    },
  },
]

export const toolsByName = Object.fromEntries(tools.map((t) => [t.name, t]))
