# Orchid Chemicals — MCP server

MCP URL: **https://www.orchidchemi.com/mcp**

Agents (Claude, Cursor, …) connect with OAuth: when you add the server, a login page opens and asks for the MCP password.

## One-time setup
1. Supabase → SQL Editor → paste and run `sql/mcp_setup.sql` (safe to run again).
   It creates `services`, `site_settings`, `social_links` (filled with the current site content) and the protected tables/functions for the MCP login.
2. Optional: add `SUPABASE_SERVICE_ROLE_KEY` in Vercel env vars (otherwise the public anon key is used, like the dashboard).

## What agents can control (53 tools)
- Products + gallery images (CRUD, bulk update/delete, categories)
- Services (CRUD, ordering)
- Contact info / site settings: phone, WhatsApp, email, address, map, working hours, default WhatsApp message
- Social media pages (CRUD)
- Partners, contact-form messages, analytics, image upload/storage, dashboard admins
- Generic `db_select / db_insert / db_update / db_delete` on every website table
- `change_mcp_password`, `revoke_all_mcp_sessions`

## Code
- `api/mcp.js` — MCP endpoint (Streamable HTTP, stateless)
- `api/oauth/[action].js` — OAuth discovery, client registration, password page, tokens
- `api/_lib/tools.js` — all tools
- The password is stored only as a bcrypt hash inside Postgres; tokens are stored hashed.
