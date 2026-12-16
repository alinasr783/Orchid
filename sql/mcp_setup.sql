-- =====================================================================
-- Orchid Chemicals — MCP setup
-- Run this ONCE in Supabase → SQL Editor (safe to re-run).
--
-- Creates:
--   * services        — site services (was hardcoded in Services.jsx)
--   * site_settings   — contact info, address, working hours … (key/value)
--   * social_links    — social media pages shown on the site
--   * mcp_* tables + functions for the MCP OAuth login (password page)
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1) services
-- ---------------------------------------------------------------------
create table if not exists public.services (
  id             bigint generated always as identity primary key,
  slug           text unique,
  title_en       text not null,
  title_ar       text,
  description_en text,
  description_ar text,
  details_en     text,
  details_ar     text,
  features_en    text[] not null default '{}',
  features_ar    text[] not null default '{}',
  icon           text,           -- lucide icon name: Beaker, TestTube, BarChart3, Microscope, Dna, Building2, Wrench …
  image_url      text,
  sort_order     integer not null default 0,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2) site_settings (key / value)
-- ---------------------------------------------------------------------
create table if not exists public.site_settings (
  key         text primary key,
  value       jsonb,
  description text,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3) social_links
-- ---------------------------------------------------------------------
create table if not exists public.social_links (
  id         bigint generated always as identity primary key,
  platform   text not null,      -- facebook | instagram | linkedin | twitter | youtube | tiktok | telegram | whatsapp | website …
  label      text,
  url        text not null,
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

-- public read access for the website; writes allowed like the rest of the site's tables
alter table public.services      enable row level security;
alter table public.site_settings enable row level security;
alter table public.social_links  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['services','site_settings','social_links'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to anon, authenticated using (true) with check (true)', t || '_write', t);
    execute format('grant all on public.%I to anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Seed data (current values from the website) — only inserted if empty
-- ---------------------------------------------------------------------
insert into public.services (slug, title_en, title_ar, description_en, description_ar, features_en, features_ar, icon, sort_order)
select * from (values
  ('pharmaceutical-apis', 'Pharmaceutical APIs', 'الخامات الدوائية (APIs)',
   'We provide European-origin certified raw materials with full GMP compliance, ensuring exceptional quality for pharmaceutical industries.',
   'نوفر خامات ذات منشأ أوروبي معتمد مع مطابقة تامة لمعايير التصنيع الجيد (GMP)، مما يضمن جودة فائقة للصناعات الدوائية.',
   array['European-origin certified','GMP standards compliance','Zero-error quality','Certified analysis certificates'],
   array['منشأ أوروبي معتمد','مطابقة لمعايير GMP','جودة صفرية الأخطاء','شهادات تحليل معتمدة'],
   'Beaker', 1),
  ('hplc-chromatography', 'HPLC & Chromatography Solutions', 'محاليل HPLC والكروماتوغرافيا',
   'High-purity solvents and solutions ensure optimal performance for precise analytical instruments and prevent impurity interference.',
   'مذيبات ومحاليل عالية النقاء تضمن أداءً مثالياً لأجهزة التحليل الدقيق وتمنع تداخل الشوائب.',
   array['Ultra-high purity 99.9%','Prevents impurity interference','Optimal device performance','Available in various quantities'],
   array['نقاء فائق 99.9%','منع تداخل الشوائب','أداء مثالي للأجهزة','توفير بكميات مختلفة'],
   'TestTube', 2),
  ('reference-standards', 'Reference & Calibration Solutions', 'المحاليل المرجعية والمعايرة',
   'Certified reference standards essential for quality control and ensuring "regulatory compliance" for laboratory analyses.',
   'معايير قياسية معتمدة ضرورية لضبط الجودة وضمان "التوافق المعياري" للتحاليل المخبرية.',
   array['ISO certified standards','Traceability certificates','High measurement accuracy','Long-term validity'],
   array['معايير ISO معتمدة','شهادات التتبع','دقة عالية في القياس','صلاحية طويلة الأمد'],
   'BarChart3', 3),
  ('lab-chemicals', 'Ultra-Pure Laboratory Chemicals', 'كيماويات المعامل فائقة النقاء',
   'A wide range of analytical and research chemicals supporting all applications from basic research to industrial development.',
   'تشكيلة واسعة من الكيماويات التحليلية والبحثية تدعم كافة التطبيقات من البحث الأساسي إلى التطوير الصناعي.',
   array['99.99% purity','Wide selection','For research & development','Secure packaging'],
   array['نقاء 99.99%','تشكيلة واسعة','للبحث والتطوير','تغليف آمن'],
   'Microscope', 4),
  ('molecular-biology-nano', 'Molecular Biology & Nanotechnology', 'البيولوجيا الجزيئية والنانو',
   'Including PCR kits and nanotechnology supplies to support sovereign scientific research.',
   'تشمل أطقم الـ PCR ومستلزمات تكنولوجيا النانو لدعم البحث العلمي السيادي.',
   array['Advanced PCR kits','Nanotechnology','Sovereign research support','Comprehensive technical training'],
   array['أطقم PCR متقدمة','تكنولوجيا النانو','دعم البحث السيادي','تدريب فني شامل'],
   'Dna', 5),
  ('lab-setup', 'Comprehensive Laboratory Setup', 'تجهيزات المختبرات الشاملة',
   'Turnkey solutions for equipping laboratories with the latest equipment and integrated technical support ensuring operational efficiency.',
   'حلول تسليم المفتاح لتجهيز المختبرات بأحدث المعدات مع دعم فني متكامل يضمن الكفاءة التشغيلية.',
   array['Turnkey delivery','Latest equipment','Integrated technical support','Quality assurance'],
   array['تسليم المفتاح','أحدث المعدات','دعم فني متكامل','ضمان الجودة'],
   'Building2', 6)
) as v(slug, title_en, title_ar, description_en, description_ar, features_en, features_ar, icon, sort_order)
where not exists (select 1 from public.services);

insert into public.site_settings (key, value, description) values
  ('phone',                  '"01104620984"',  'Phone number shown on the site'),
  ('whatsapp_number',        '"201104620984"', 'WhatsApp number in international format, digits only (used for wa.me links)'),
  ('email',                  '"sales@orchidchemi.com"', 'Contact email'),
  ('phone_note_ar',          '"متاح من 9 صباحاً حتى 5 مساءً"', 'Note under phone (Arabic)'),
  ('phone_note_en',          '"Available from 9 AM to 5 PM"', 'Note under phone (English)'),
  ('email_note_ar',          '"نرد خلال 24 ساعة"', 'Note under email (Arabic)'),
  ('email_note_en',          '"Response within 24 hours"', 'Note under email (English)'),
  ('address_ar',             '"1 شارع الجوت، أمام محطة مترو كلية الزراعة"', 'Address line 1 (Arabic)'),
  ('address_en',             '"1 El-Gout Street, In front of Agriculture College Metro Station"', 'Address line 1 (English)'),
  ('address_line2_ar',       '"جامعة عين شمس، القاهرة"', 'Address line 2 (Arabic)'),
  ('address_line2_en',       '"Ain Shams University, Cairo"', 'Address line 2 (English)'),
  ('footer_address_ar',      '"1 شارع الجوت، القاهرة"', 'Short address in footer (Arabic)'),
  ('footer_address_en',      '"1 El-Gout Street, Cairo"', 'Short address in footer (English)'),
  ('map_url',                '""', 'Google Maps link (optional)'),
  ('working_hours_ar',       '"السبت - الخميس: 9 ص - 5 م"', 'Working hours (Arabic)'),
  ('working_hours_en',       '"Saturday - Thursday: 9 AM - 5 PM"', 'Working hours (English)'),
  ('working_hours_note_ar',  '"الجمعة: مغلق"', 'Working hours note (Arabic)'),
  ('working_hours_note_en',  '"Friday: Closed"', 'Working hours note (English)'),
  ('whatsapp_message_ar',    '"مرحباً، أود الاستفسار عن خدماتكم"', 'Default WhatsApp message (Arabic)'),
  ('whatsapp_message_en',    '"Hello, I would like to inquire about your services"', 'Default WhatsApp message (English)')
on conflict (key) do nothing;

insert into public.social_links (platform, label, url, sort_order)
select 'facebook', 'Facebook', 'https://www.facebook.com/share/1FPbbgPCRq/', 1
where not exists (select 1 from public.social_links);

-- ---------------------------------------------------------------------
-- 4) MCP OAuth (password login) — private tables, accessed only via
--    SECURITY DEFINER functions below. Nobody can read them with the
--    public key.
-- ---------------------------------------------------------------------
create table if not exists public.mcp_config (
  id            integer primary key default 1 check (id = 1),
  password_hash text not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.mcp_auth_codes (
  code_hash      text primary key,
  client_id      text,
  redirect_uri   text not null,
  code_challenge text not null,
  scope          text,
  expires_at     timestamptz not null,
  created_at     timestamptz not null default now()
);

create table if not exists public.mcp_tokens (
  id                 bigint generated always as identity primary key,
  access_token_hash  text not null unique,
  refresh_token_hash text not null unique,
  client_id          text,
  scope              text,
  access_expires_at  timestamptz not null,
  refresh_expires_at timestamptz not null,
  revoked            boolean not null default false,
  created_at         timestamptz not null default now(),
  last_used_at       timestamptz
);

create table if not exists public.mcp_login_attempts (
  id         bigint generated always as identity primary key,
  success    boolean not null,
  created_at timestamptz not null default now()
);

alter table public.mcp_config         enable row level security;
alter table public.mcp_auth_codes     enable row level security;
alter table public.mcp_tokens         enable row level security;
alter table public.mcp_login_attempts enable row level security;
revoke all on public.mcp_config, public.mcp_auth_codes, public.mcp_tokens, public.mcp_login_attempts from anon, authenticated;

-- password: bcrypt hash (the plain password is NOT stored anywhere)
insert into public.mcp_config (id, password_hash)
values (1, '$2a$10$bX.Svtnas1DbpGT2lFjhweGVeL6z3WsfXcRay4C8mgxIYbWdloOuu')
on conflict (id) do nothing;

-- helpers --------------------------------------------------------------
create or replace function public.mcp__sha256(p text)
returns text language sql immutable
set search_path = public, extensions
as $$ select encode(extensions.digest(p, 'sha256'), 'hex') $$;

create or replace function public.mcp__random_token()
returns text language sql volatile
set search_path = public, extensions
as $$ select rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=') $$;

revoke all on function public.mcp__sha256(text) from public, anon, authenticated;
revoke all on function public.mcp__random_token() from public, anon, authenticated;

-- check password, return a one-time authorization code --------------------
create or replace function public.mcp_authorize(
  p_password text, p_client_id text, p_redirect_uri text, p_code_challenge text, p_scope text default null
) returns text
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_fail int;
  v_code text;
begin
  select count(*) into v_fail from mcp_login_attempts
   where success = false and created_at > now() - interval '15 minutes';
  if v_fail >= 10 then
    raise exception 'too_many_attempts';
  end if;

  select password_hash into v_hash from mcp_config where id = 1;
  if v_hash is null or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    insert into mcp_login_attempts(success) values (false);
    return null;  -- wrong password (no exception, so the failed attempt is kept for rate limiting)
  end if;
  insert into mcp_login_attempts(success) values (true);

  if coalesce(p_code_challenge, '') = '' or coalesce(p_redirect_uri, '') = '' then
    raise exception 'invalid_request';
  end if;

  delete from mcp_auth_codes where expires_at < now();
  delete from mcp_login_attempts where created_at < now() - interval '7 days';

  v_code := mcp__random_token();
  insert into mcp_auth_codes(code_hash, client_id, redirect_uri, code_challenge, scope, expires_at)
  values (mcp__sha256(v_code), p_client_id, p_redirect_uri, p_code_challenge, p_scope, now() + interval '10 minutes');
  return v_code;
end $$;

-- issue a token pair (internal) ------------------------------------------
create or replace function public.mcp__issue(p_client_id text, p_scope text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_access text := mcp__random_token();
  v_refresh text := mcp__random_token();
begin
  insert into mcp_tokens(access_token_hash, refresh_token_hash, client_id, scope, access_expires_at, refresh_expires_at)
  values (mcp__sha256(v_access), mcp__sha256(v_refresh), p_client_id, p_scope,
          now() + interval '30 days', now() + interval '365 days');
  return jsonb_build_object(
    'access_token', v_access,
    'token_type', 'Bearer',
    'expires_in', 30 * 24 * 3600,
    'refresh_token', v_refresh,
    'scope', coalesce(p_scope, 'mcp')
  );
end $$;
revoke all on function public.mcp__issue(text, text) from public, anon, authenticated;

-- exchange code (+ PKCE verifier) for tokens -----------------------------
create or replace function public.mcp_exchange_code(
  p_code text, p_code_verifier text, p_redirect_uri text, p_client_id text default null
) returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  r mcp_auth_codes%rowtype;
  v_challenge text;
begin
  delete from mcp_auth_codes where code_hash = mcp__sha256(coalesce(p_code, '')) returning * into r;
  if r.code_hash is null or r.expires_at < now() then
    raise exception 'invalid_grant';
  end if;
  if r.redirect_uri <> coalesce(p_redirect_uri, r.redirect_uri) then
    raise exception 'invalid_grant';
  end if;
  v_challenge := rtrim(translate(encode(extensions.digest(coalesce(p_code_verifier, ''), 'sha256'), 'base64'), '+/', '-_'), '=');
  if v_challenge <> r.code_challenge then
    raise exception 'invalid_grant';
  end if;
  return mcp__issue(coalesce(r.client_id, p_client_id), r.scope);
end $$;

-- refresh -------------------------------------------------------------
create or replace function public.mcp_refresh_token(p_refresh_token text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  r mcp_tokens%rowtype;
begin
  update mcp_tokens set revoked = true
   where refresh_token_hash = mcp__sha256(coalesce(p_refresh_token, ''))
     and revoked = false and refresh_expires_at > now()
  returning * into r;
  if r.id is null then
    raise exception 'invalid_grant';
  end if;
  delete from mcp_tokens where revoked and created_at < now() - interval '30 days';
  return mcp__issue(r.client_id, r.scope);
end $$;

-- validate an access token -------------------------------------------
create or replace function public.mcp_check_token(p_token text)
returns boolean
language plpgsql security definer
set search_path = public, extensions
as $$
declare v_id bigint;
begin
  update mcp_tokens set last_used_at = now()
   where access_token_hash = mcp__sha256(coalesce(p_token, ''))
     and revoked = false and access_expires_at > now()
  returning id into v_id;
  return v_id is not null;
end $$;

-- revoke ALL tokens (log every agent out) — needs the password ---------
create or replace function public.mcp_revoke_all(p_password text)
returns integer
language plpgsql security definer
set search_path = public, extensions
as $$
declare v_hash text; v_n int;
begin
  select password_hash into v_hash from mcp_config where id = 1;
  if extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    raise exception 'invalid_password';
  end if;
  update mcp_tokens set revoked = true where revoked = false;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- change password (needs a valid MCP token + the new password) ---------
create or replace function public.mcp_change_password(p_token text, p_new_password text)
returns boolean
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if not mcp_check_token(p_token) then
    raise exception 'unauthorized';
  end if;
  if length(coalesce(p_new_password, '')) < 8 then
    raise exception 'password_too_short';
  end if;
  update mcp_config set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = 1;
  return true;
end $$;

revoke all on function public.mcp_authorize(text, text, text, text, text) from public;
revoke all on function public.mcp_exchange_code(text, text, text, text) from public;
revoke all on function public.mcp_refresh_token(text) from public;
revoke all on function public.mcp_check_token(text) from public;
revoke all on function public.mcp_revoke_all(text) from public;
revoke all on function public.mcp_change_password(text, text) from public;
grant execute on function public.mcp_authorize(text, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.mcp_exchange_code(text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.mcp_refresh_token(text) to anon, authenticated, service_role;
grant execute on function public.mcp_check_token(text) to anon, authenticated, service_role;
grant execute on function public.mcp_revoke_all(text) to anon, authenticated, service_role;
grant execute on function public.mcp_change_password(text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
