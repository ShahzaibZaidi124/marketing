-- ============================================================================
-- NexTech — Admin service + package management RPCs
--   20261223140000_add_admin_service_management.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261124120000_add_admin_access.sql          (already applied),
--             20261125140000_add_admin_services_directory.sql (already applied),
--             20261223120000_extend_service_packages.sql  (must be applied first).
--
-- WHY THIS EXISTS
--   Only the NexTech owner and approved admins may create, edit, activate,
--   deactivate and manage services and packages. Neither role holds direct write
--   access to public.services / public.service_packages (the tables grant
--   authenticated SELECT only, and there is no write policy), so every catalog
--   change happens on the server, through SECURITY DEFINER functions owned by
--   postgres with an empty search_path, each gated by public.has_admin_access()
--   and raising SQLSTATE 42501 for anyone else:
--
--     public.admin_service_catalog()          -- read all services, incl. inactive
--     public.create_service()                 -- add a service (slug id server-side)
--     public.update_service()                 -- edit name/description/price/period/active
--     public.delete_service()                 -- delete, only when it has no packages
--     public.create_service_package()         -- add a package to a service
--     public.update_service_package()         -- edit a package
--     public.delete_service_package()         -- delete a package
--
--   The browser never sends an id when creating: the service id is derived from
--   the name, and a package id from "<service-id>-<package-name>", on the server,
--   so a caller can never choose or overwrite a row id. A second service with the
--   same name, or a second package with the same name on the same service, is
--   refused with SQLSTATE 23505. That check is only a friendly pre-check: two
--   concurrent callers could both pass it, so §1c adds two case-insensitive
--   UNIQUE indexes that make a duplicate name impossible at the database.
--
--   A package's billing period ALWAYS follows its service. Creating or updating a
--   package must use the parent service's period (a different one is refused with
--   SQLSTATE 22023), and changing a service's period (§4) moves its packages to
--   the same period inside the same transaction. A service and its packages can
--   therefore never disagree.
--
--   CONCURRENCY — every service/package RPC first takes a row lock on the parent
--   public.services row ("select ... for update"). That row is the single
--   serialization point for one service, and it is ALWAYS taken FIRST, before any
--   package row, so the lock order is uniform (service row, then package rows)
--   and these RPCs cannot deadlock against each other. Under that lock:
--     * create_service_package / update_service_package read the service period
--       and then write the package, so neither can race update_service's period
--       change — the loser waits, then reads the committed period;
--     * update_service holds the lock while it re-points its packages' period;
--     * delete_service holds the lock while it counts packages, so a package
--       insert cannot slip into the gap between the check and the delete;
--     * delete_service_package takes the same service lock first, keeping the
--       single lock order.
--   Calls on DIFFERENT services touch different rows and therefore never contend.
--
--   Package features are validated as a JSON array of NON-EMPTY strings, each at
--   most 200 characters, with at most 20 items. Numbers, objects, nested arrays,
--   JSON null and empty strings are all rejected (chosen with jsonb_typeof per
--   element, so unlike the old jsonb_array_elements_text form nothing is coerced
--   to text and accepted).
--
--   A service is never deleted while it still has packages (SQLSTATE 23503); the
--   ON DELETE CASCADE foreign key from the catalog migration stays in place but
--   is never reached, because the guard runs first. Deleting a service can NEVER
--   reach order history: public.orders is a denormalized snapshot — service_id is
--   a plain text column with NO foreign key to the catalog — so no order row is
--   cascaded or altered by a catalog change. This is asserted by §10.6. The
--   deletion RULE is unchanged — a service with packages still cannot be deleted;
--   §5 only acquires the service row lock first, so the "still has packages?"
--   check cannot race a concurrent package insert.
--
--   This mirrors the already-applied category RPCs (20261125210000):
--   same gate, same error codes, same fail-closed postconditions. It is a NEW
--   file because migrations already applied are never edited in place.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO
--   * it never touches public.categories, CATEGORIZATION or the admin category
--     RPCs — categories are preserved as-is, only their screen was removed
--   * it never touches public.profiles, public.orders, public.owner_accounts or
--     public.admin_accounts
--   * it creates, drops or alters NO RLS policy and NO table. The only schema
--     objects it adds are two case-insensitive UNIQUE indexes (§1c) that make a
--     duplicate service/package name impossible even under concurrent callers
--   * it grants NO direct DML on public.services / public.service_packages to
--     authenticated — only the seven RPCs above
--   * it never grants EXECUTE to anon or public
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
do $$
declare
  v_rec   record;
  v_owner name;
  v_ok    boolean;
  v_col   record;
begin
  if to_regprocedure('public.has_admin_access()') is null then
    raise exception '§1 failed: public.has_admin_access() is missing. Apply 20261124120000_add_admin_access.sql first.';
  end if;

  select p.prosecdef, p.pronargs, p.prorettype, p.proconfig,
         (select r.rolname from pg_roles r where r.oid = p.proowner) as owner
    into v_rec
  from pg_proc p
  where p.oid = 'public.has_admin_access()'::regprocedure;

  if v_rec.pronargs <> 0 or v_rec.prorettype <> 'boolean'::regtype then
    raise exception '§1 failed: public.has_admin_access() must be a zero-argument boolean function.';
  end if;
  if not v_rec.prosecdef then
    raise exception '§1 failed: public.has_admin_access() must be SECURITY DEFINER.';
  end if;

  v_owner := v_rec.owner;
  if v_owner is null or v_owner <> 'postgres' then
    raise exception '§1 failed: public.has_admin_access() must be owned by postgres, found %.', coalesce(v_owner, 'NULL');
  end if;

  select exists (select 1 from unnest(v_rec.proconfig) as cfg where cfg = 'search_path=""')
    into v_ok;
  if not coalesce(v_ok, false) then
    raise exception '§1 failed: public.has_admin_access() must set an empty search_path.';
  end if;

  if to_regclass('public.services') is null or to_regclass('public.service_packages') is null then
    raise exception '§1 failed: the service catalog tables are missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;

  for v_col in
    select * from (values
      ('services',         'billing_period'),
      ('services',         'sort_order'),
      ('service_packages', 'delivery_days'),
      ('service_packages', 'revisions'),
      ('service_packages', 'support_level'),
      ('service_packages', 'features'),
      ('service_packages', 'billing_period'),
      ('service_packages', 'sort_order')
    ) as t(tbl, col)
  loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = ('public.' || v_col.tbl)::regclass
        and a.attname  = v_col.col
        and a.attnum   > 0
        and not a.attisdropped
    ) then
      raise exception '§1 failed: public.%.% is missing. Apply 20261223120000_extend_service_packages.sql first.',
        v_col.tbl, v_col.col;
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- §1b  Session-scoped normalizer (lives only inside pg_temp; never persisted)
-- ============================================================================
-- Lowercases, strips SQL comments and collapses whitespace so a body assertion
-- can look for whole tokens regardless of how the SQL was formatted.
create or replace function pg_temp.norm_sql(input text)
returns text
language sql
immutable
as $$
  select btrim(
           regexp_replace(
             regexp_replace(
               regexp_replace(lower(coalesce(input, '')), '/\*([^*]|\*[^/])*\*/', ' ', 'g'),
               '--[^\n]*', ' ', 'g'),
             '\s+', ' ', 'g'));
$$;

-- ============================================================================
-- §1c  Database-level uniqueness backstop for service and package names
-- ============================================================================
-- The RPCs above pre-check for a duplicate name and raise SQLSTATE 23505, but a
-- pre-check is racy: two concurrent callers can both read "no duplicate" and
-- both insert. These two case-insensitive UNIQUE indexes make a duplicate name
-- impossible at the database, so the race is closed. They mirror the already
-- applied public.categories index (categories_name_lower_key, 20261125200000).
--
-- Creation is intentionally fail-closed: if the existing rows already contain a
-- case-insensitive duplicate, the guard below stops the migration with a clear
-- message instead of failing deep inside index creation. Nothing is deleted or
-- "deduplicated" automatically.
do $$
begin
  if exists (
    select 1 from public.services
    group by lower(btrim(name))
    having count(*) > 1
  ) then
    raise exception '§1c failed: public.services already contains case-insensitive duplicate names. Resolve them before the unique index can be created.';
  end if;

  if exists (
    select 1 from public.service_packages
    group by service_id, lower(btrim(name))
    having count(*) > 1
  ) then
    raise exception '§1c failed: public.service_packages already contains case-insensitive duplicate names on a service. Resolve them before the unique index can be created.';
  end if;
end;
$$;

create unique index if not exists services_name_lower_key
  on public.services (lower(btrim(name)));

create unique index if not exists service_packages_name_lower_key
  on public.service_packages (service_id, lower(btrim(name)));

-- ============================================================================
-- §2  Read: every service, including inactive, for the owner + approved admins
-- ============================================================================
create or replace function public.admin_service_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_services jsonb;
begin
  if not public.has_admin_access() then
    raise exception 'The service catalog is available to the owner and approved admins only.'
      using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(service)), '[]'::jsonb)
    into v_services
  from (
    select s.id,
           s.name,
           s.description,
           s.base_price,
           s.currency,
           s.is_active,
           s.billing_period,
           s.sort_order,
           s.created_at,
           (select count(*) from public.service_packages p where p.service_id = s.id) as package_count
    from public.services s
    order by s.sort_order asc, s.name asc, s.id asc
  ) as service;

  return v_services;
end;
$$;

-- ============================================================================
-- §3  Create a service: the id is derived on the server, the browser never picks it
-- ============================================================================
create or replace function public.create_service(
  p_name           text,
  p_description    text,
  p_base_price     numeric,
  p_billing_period text,
  p_is_active      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_desc   text := btrim(coalesce(p_description, ''));
  v_period text := coalesce(nullif(btrim(coalesce(p_billing_period, '')), ''), 'one_time');
  v_active boolean := coalesce(p_is_active, true);
  v_order  integer;
  v_base   text;
  v_id     text;
  v_suffix int := 1;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if v_name = '' then
    raise exception 'A service name is required.' using errcode = '22023';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'Service names must be 120 characters or fewer.' using errcode = '22023';
  end if;
  if char_length(v_desc) > 500 then
    raise exception 'Service descriptions must be 500 characters or fewer.' using errcode = '22023';
  end if;
  if p_base_price is null or p_base_price < 0 then
    raise exception 'A service base price of zero or more is required.' using errcode = '22023';
  end if;
  if v_period not in ('one_time', 'monthly') then
    raise exception 'The billing period must be one_time or monthly.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.services s
    where lower(btrim(s.name)) = lower(v_name)
  ) then
    raise exception 'A service with that name already exists.' using errcode = '23505';
  end if;

  v_base := btrim(regexp_replace(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '^-+|-+$', '', 'g'));
  if v_base = '' then
    raise exception 'A service name must contain at least one letter or number.' using errcode = '22023';
  end if;
  v_base := left(v_base, 100);
  v_id   := v_base;
  while exists (select 1 from public.services s where s.id = v_id) loop
    v_suffix := v_suffix + 1;
    v_id     := v_base || '-' || v_suffix::text;
  end loop;

  select coalesce(max(s.sort_order), 0) + 1 into v_order from public.services s;

  insert into public.services (id, name, description, base_price, currency, is_active, billing_period, sort_order)
  values (v_id, v_name, v_desc, p_base_price, 'PKR', v_active, v_period, v_order);

  return jsonb_build_object(
    'id',             v_id,
    'name',           v_name,
    'description',    v_desc,
    'base_price',     p_base_price,
    'currency',       'PKR',
    'is_active',      v_active,
    'billing_period', v_period,
    'sort_order',     v_order,
    'package_count',  0
  );
end;
$$;

-- ============================================================================
-- §4  Update a service
-- ============================================================================
create or replace function public.update_service(
  p_id             text,
  p_name           text,
  p_description    text,
  p_base_price     numeric,
  p_billing_period text,
  p_is_active      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_desc   text := btrim(coalesce(p_description, ''));
  v_period text := coalesce(nullif(btrim(coalesce(p_billing_period, '')), ''), 'one_time');
  v_active boolean := coalesce(p_is_active, true);
  v_order  integer;
  v_count  int;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if p_id is null or btrim(p_id) = '' then
    raise exception 'A service id is required.' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'A service name is required.' using errcode = '22023';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'Service names must be 120 characters or fewer.' using errcode = '22023';
  end if;
  if char_length(v_desc) > 500 then
    raise exception 'Service descriptions must be 500 characters or fewer.' using errcode = '22023';
  end if;
  if p_base_price is null or p_base_price < 0 then
    raise exception 'A service base price of zero or more is required.' using errcode = '22023';
  end if;
  if v_period not in ('one_time', 'monthly') then
    raise exception 'The billing period must be one_time or monthly.' using errcode = '22023';
  end if;

  -- Take the service row lock FIRST (uniform lock order: service row, then
  -- package rows) and hold it until commit, so the period change below and the
  -- package synchronisation can never interleave with a concurrent package write.
  select s.sort_order into v_order
  from public.services s
  where s.id = p_id
  for update;
  if not found then
    raise exception 'Service % does not exist.', p_id using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.services s
    where s.id <> p_id and lower(btrim(s.name)) = lower(v_name)
  ) then
    raise exception 'A service with that name already exists.' using errcode = '23505';
  end if;

  update public.services
     set name           = v_name,
         description    = v_desc,
         base_price     = p_base_price,
         billing_period = v_period,
         is_active      = v_active
   where id = p_id;

  -- A package's billing period always follows its service. Moving the service
  -- to a new period moves every one of its packages to the same period, inside
  -- this same transaction, so a service and its packages can never disagree.
  update public.service_packages
     set billing_period = v_period
   where service_id = p_id
     and billing_period <> v_period;

  select count(*) into v_count from public.service_packages p where p.service_id = p_id;

  return jsonb_build_object(
    'id',             p_id,
    'name',           v_name,
    'description',    v_desc,
    'base_price',     p_base_price,
    'currency',       'PKR',
    'is_active',      v_active,
    'billing_period', v_period,
    'sort_order',     v_order,
    'package_count',  v_count
  );
end;
$$;

-- ============================================================================
-- §5  Delete a service: refused while any package still belongs to it
-- ============================================================================
create or replace function public.delete_service(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text;
  v_count int;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if p_id is null or btrim(p_id) = '' then
    raise exception 'A service id is required.' using errcode = '22023';
  end if;

  -- Lock the service row FIRST so the "has packages?" check below cannot race a
  -- concurrent create_service_package (which takes the same lock before it
  -- inserts). Uniform lock order: service row, then package rows.
  select s.name into v_name
  from public.services s
  where s.id = p_id
  for update;
  if not found then
    raise exception 'Service % does not exist.', p_id using errcode = 'P0002';
  end if;

  select count(*) into v_count from public.service_packages p where p.service_id = p_id;
  if v_count > 0 then
    raise exception 'This service still has % package(s). Delete its packages before deleting the service.', v_count
      using errcode = '23503';
  end if;

  delete from public.services where id = p_id;

  return jsonb_build_object('deleted_id', p_id, 'name', v_name);
end;
$$;

-- ============================================================================
-- §6  Create a package: the id is "<service-id>-<package-name-slug>"
-- ============================================================================
create or replace function public.create_service_package(
  p_service_id     text,
  p_name           text,
  p_description    text,
  p_price          numeric,
  p_delivery_days  integer,
  p_revisions      integer,
  p_support_level  text,
  p_features       jsonb,
  p_billing_period text,
  p_is_active      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_name, ''));
  v_desc     text := btrim(coalesce(p_description, ''));
  v_days     integer := coalesce(p_delivery_days, 0);
  v_revs     integer := coalesce(p_revisions, 0);
  v_support  text := coalesce(nullif(btrim(coalesce(p_support_level, '')), ''), 'Standard');
  v_features jsonb := coalesce(p_features, '[]'::jsonb);
  v_period   text := coalesce(nullif(btrim(coalesce(p_billing_period, '')), ''), 'one_time');
  v_active   boolean := coalesce(p_is_active, true);
  v_service_period text;
  v_prefix   text;
  v_slug     text;
  v_id       text;
  v_suffix   int := 1;
  v_order    integer;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if p_service_id is null or btrim(p_service_id) = '' then
    raise exception 'A service id is required.' using errcode = '22023';
  end if;

  -- Lock the parent service row FIRST, before reading its billing period and
  -- before inserting the package, so the period read and the insert are atomic
  -- with respect to a concurrent update_service period change.
  select s.billing_period into v_service_period
  from public.services s
  where s.id = p_service_id
  for update;
  if not found then
    raise exception 'Service % does not exist.', p_service_id using errcode = 'P0002';
  end if;

  if v_name = '' then
    raise exception 'A package name is required.' using errcode = '22023';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'Package names must be 120 characters or fewer.' using errcode = '22023';
  end if;
  if char_length(v_desc) > 500 then
    raise exception 'Package descriptions must be 500 characters or fewer.' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'A package price of zero or more is required.' using errcode = '22023';
  end if;
  if v_days < 0 then
    raise exception 'Delivery days must be zero or more.' using errcode = '22023';
  end if;
  if v_revs < 0 or v_revs > 3 then
    raise exception 'Revisions must be between 0 and 3.' using errcode = '22023';
  end if;
  if v_support not in ('Standard', 'Priority', 'Highest-priority') then
    raise exception 'The support level must be Standard, Priority or Highest-priority.' using errcode = '22023';
  end if;
  if v_period not in ('one_time', 'monthly') then
    raise exception 'The billing period must be one_time or monthly.' using errcode = '22023';
  end if;
  -- A package's billing period always follows its service: an explicit period
  -- that differs is refused (SQLSTATE 22023); when none is supplied the parent
  -- service's period is inherited, so the two can never disagree.
  if btrim(coalesce(p_billing_period, '')) = '' then
    v_period := coalesce(v_service_period, 'one_time');
  elsif v_period <> coalesce(v_service_period, 'one_time') then
    raise exception 'A package must use its service''s billing period (%).', coalesce(v_service_period, 'one_time')
      using errcode = '22023';
  end if;
  -- Features: a JSON array of at most 20 NON-EMPTY strings, each 200 characters
  -- or fewer. Each element is checked with jsonb_typeof so numbers, objects,
  -- nested arrays and JSON null are rejected instead of being coerced to text.
  if jsonb_typeof(v_features) <> 'array' then
    raise exception 'Features must be a list.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_features) > 20
     or exists (
       select 1
       from jsonb_array_elements(v_features) as f(feature)
       where jsonb_typeof(f.feature) <> 'string'
          or btrim(f.feature #>> '{}') = ''
          or char_length(f.feature #>> '{}') > 200
     ) then
    raise exception 'Features must be up to 20 non-empty strings of 200 characters or fewer.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.service_packages p
    where p.service_id = p_service_id and lower(btrim(p.name)) = lower(v_name)
  ) then
    raise exception 'A package with that name already exists on this service.' using errcode = '23505';
  end if;

  v_slug := btrim(regexp_replace(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '^-+|-+$', '', 'g'));
  if v_slug = '' then
    raise exception 'A package name must contain at least one letter or number.' using errcode = '22023';
  end if;

  -- Package ids are unique PER SERVICE: public.service_packages has PRIMARY KEY
  -- (service_id, id) (20261115192000), so the collision loop below is scoped to
  -- the same service_id — the exact uniqueness scope of that key. It must not
  -- scan other services, and a package id that is only "taken" on a different
  -- service is irrelevant here. The id must ALSO satisfy the table CHECK
  -- id ~ '^[a-zA-Z0-9_-]{1,120}$', so "<service-id>-<slug>" and the collided
  -- "<service-id>-<slug>-<suffix>" must always total 120 characters or fewer.
  v_prefix := left(p_service_id, 80) || '-';

  -- "<service-id>-<slug>": keep the original 40-character slug cap, but never let
  -- the whole id exceed 120 characters.
  v_id := v_prefix || left(v_slug, greatest(1, least(40, 120 - char_length(v_prefix))));
  while exists (select 1 from public.service_packages p where p.service_id = p_service_id and p.id = v_id) loop
    v_suffix := v_suffix + 1;
    -- "<service-id>-<slug>-<suffix>": keep the original 30-character slug cap, but
    -- reserve exactly the room the "-<suffix>" tail needs so the id stays <= 120.
    v_id := v_prefix
            || left(v_slug, greatest(1, least(30, 120 - char_length(v_prefix) - 1 - char_length(v_suffix::text))))
            || '-' || v_suffix::text;
  end loop;

  select coalesce(max(p.sort_order), 0) + 1 into v_order
  from public.service_packages p where p.service_id = p_service_id;

  insert into public.service_packages (
    service_id, id, name, description, price, currency, is_active,
    delivery_days, revisions, support_level, features, billing_period, sort_order
  )
  values (
    p_service_id, v_id, v_name, v_desc, p_price, 'PKR', v_active,
    v_days, v_revs, v_support, v_features, v_period, v_order
  );

  return jsonb_build_object(
    'service_id',     p_service_id,
    'id',             v_id,
    'name',           v_name,
    'description',    v_desc,
    'price',          p_price,
    'currency',       'PKR',
    'is_active',      v_active,
    'delivery_days',  v_days,
    'revisions',      v_revs,
    'support_level',  v_support,
    'features',       v_features,
    'billing_period', v_period,
    'sort_order',     v_order
  );
end;
$$;

-- ============================================================================
-- §7  Update a package
-- ============================================================================
create or replace function public.update_service_package(
  p_service_id     text,
  p_id             text,
  p_name           text,
  p_description    text,
  p_price          numeric,
  p_delivery_days  integer,
  p_revisions      integer,
  p_support_level  text,
  p_features       jsonb,
  p_billing_period text,
  p_is_active      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_name, ''));
  v_desc     text := btrim(coalesce(p_description, ''));
  v_days     integer := coalesce(p_delivery_days, 0);
  v_revs     integer := coalesce(p_revisions, 0);
  v_support  text := coalesce(nullif(btrim(coalesce(p_support_level, '')), ''), 'Standard');
  v_features jsonb := coalesce(p_features, '[]'::jsonb);
  v_period   text := coalesce(nullif(btrim(coalesce(p_billing_period, '')), ''), 'one_time');
  v_active   boolean := coalesce(p_is_active, true);
  v_service_period text;
  v_order    integer;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if p_service_id is null or btrim(p_service_id) = '' or p_id is null or btrim(p_id) = '' then
    raise exception 'A service id and a package id are required.' using errcode = '22023';
  end if;

  -- Lock the parent service row FIRST (uniform lock order: service row, then
  -- package row) before reading the package or its billing period, so neither the
  -- read nor the update below can race update_service's period synchronisation.
  select s.billing_period into v_service_period
  from public.services s
  where s.id = p_service_id
  for update;
  if not found then
    raise exception 'Service % does not exist.', p_service_id using errcode = 'P0002';
  end if;

  select p.sort_order into v_order
  from public.service_packages p
  where p.service_id = p_service_id and p.id = p_id;
  if not found then
    raise exception 'Package % does not exist on service %.', p_id, p_service_id using errcode = 'P0002';
  end if;

  if v_name = '' then
    raise exception 'A package name is required.' using errcode = '22023';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'Package names must be 120 characters or fewer.' using errcode = '22023';
  end if;
  if char_length(v_desc) > 500 then
    raise exception 'Package descriptions must be 500 characters or fewer.' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'A package price of zero or more is required.' using errcode = '22023';
  end if;
  if v_days < 0 then
    raise exception 'Delivery days must be zero or more.' using errcode = '22023';
  end if;
  if v_revs < 0 or v_revs > 3 then
    raise exception 'Revisions must be between 0 and 3.' using errcode = '22023';
  end if;
  if v_support not in ('Standard', 'Priority', 'Highest-priority') then
    raise exception 'The support level must be Standard, Priority or Highest-priority.' using errcode = '22023';
  end if;
  if v_period not in ('one_time', 'monthly') then
    raise exception 'The billing period must be one_time or monthly.' using errcode = '22023';
  end if;
  -- A package's billing period always follows its service: an explicit period
  -- that differs is refused (SQLSTATE 22023); when none is supplied the parent
  -- service's period is inherited, so the two can never disagree.
  if btrim(coalesce(p_billing_period, '')) = '' then
    v_period := coalesce(v_service_period, 'one_time');
  elsif v_period <> coalesce(v_service_period, 'one_time') then
    raise exception 'A package must use its service''s billing period (%).', coalesce(v_service_period, 'one_time')
      using errcode = '22023';
  end if;
  -- Features: a JSON array of at most 20 NON-EMPTY strings, each 200 characters
  -- or fewer. Each element is checked with jsonb_typeof so numbers, objects,
  -- nested arrays and JSON null are rejected instead of being coerced to text.
  if jsonb_typeof(v_features) <> 'array' then
    raise exception 'Features must be a list.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_features) > 20
     or exists (
       select 1
       from jsonb_array_elements(v_features) as f(feature)
       where jsonb_typeof(f.feature) <> 'string'
          or btrim(f.feature #>> '{}') = ''
          or char_length(f.feature #>> '{}') > 200
     ) then
    raise exception 'Features must be up to 20 non-empty strings of 200 characters or fewer.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.service_packages p
    where p.service_id = p_service_id and p.id <> p_id and lower(btrim(p.name)) = lower(v_name)
  ) then
    raise exception 'A package with that name already exists on this service.' using errcode = '23505';
  end if;

  update public.service_packages
     set name           = v_name,
         description    = v_desc,
         price          = p_price,
         delivery_days  = v_days,
         revisions      = v_revs,
         support_level  = v_support,
         features       = v_features,
         billing_period = v_period,
         is_active      = v_active
   where service_id = p_service_id and id = p_id;

  return jsonb_build_object(
    'service_id',     p_service_id,
    'id',             p_id,
    'name',           v_name,
    'description',    v_desc,
    'price',          p_price,
    'currency',       'PKR',
    'is_active',      v_active,
    'delivery_days',  v_days,
    'revisions',      v_revs,
    'support_level',  v_support,
    'features',       v_features,
    'billing_period', v_period,
    'sort_order',     v_order
  );
end;
$$;

-- ============================================================================
-- §8  Delete a package
-- ============================================================================
create or replace function public.delete_service_package(
  p_service_id text,
  p_id         text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.has_admin_access() then
    raise exception 'Only the NexTech owner and approved admins can manage services.'
      using errcode = '42501';
  end if;

  if p_service_id is null or btrim(p_service_id) = '' or p_id is null or btrim(p_id) = '' then
    raise exception 'A service id and a package id are required.' using errcode = '22023';
  end if;

  -- Lock the parent service row FIRST, keeping the one uniform lock order shared
  -- with create_service_package / update_service / delete_service (service row
  -- before package rows), so this delete cannot deadlock with them or race the
  -- service deletion check.
  perform 1 from public.services s where s.id = p_service_id for update;
  if not found then
    raise exception 'Service % does not exist.', p_service_id using errcode = 'P0002';
  end if;

  select p.name into v_name
  from public.service_packages p
  where p.service_id = p_service_id and p.id = p_id;
  if not found then
    raise exception 'Package % does not exist on service %.', p_id, p_service_id using errcode = 'P0002';
  end if;

  delete from public.service_packages
   where service_id = p_service_id and id = p_id;

  return jsonb_build_object('service_id', p_service_id, 'deleted_id', p_id, 'name', v_name);
end;
$$;

-- ============================================================================
-- §9  Ownership pinning + grants
-- ============================================================================
do $$
declare
  v_sig   text;
  v_sigs  text[] := array[
    'public.admin_service_catalog()',
    'public.create_service(text,text,numeric,text,boolean)',
    'public.update_service(text,text,text,numeric,text,boolean)',
    'public.delete_service(text)',
    'public.create_service_package(text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.update_service_package(text,text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.delete_service_package(text,text)'
  ];
  v_owner name;
begin
  foreach v_sig in array v_sigs loop
    select r.rolname
      into v_owner
    from pg_proc p
    join pg_roles r on r.oid = p.proowner
    where p.oid = v_sig::regprocedure;

    if v_owner is null then
      raise exception '§9 failed: could not resolve the owner role of %.', v_sig;
    end if;

    if v_owner <> 'postgres' then
      begin
        execute format('alter function %s owner to postgres', v_sig);
      exception
        when insufficient_privilege then
          raise exception 'Could not transfer ownership of % from % to postgres. Run this migration as the postgres role.', v_sig, v_owner;
      end;
    end if;
  end loop;
end;
$$;

revoke all on function public.admin_service_catalog() from public, anon;
revoke all on function public.create_service(text, text, numeric, text, boolean) from public, anon;
revoke all on function public.update_service(text, text, text, numeric, text, boolean) from public, anon;
revoke all on function public.delete_service(text) from public, anon;
revoke all on function public.create_service_package(text, text, text, numeric, integer, integer, text, jsonb, text, boolean) from public, anon;
revoke all on function public.update_service_package(text, text, text, text, numeric, integer, integer, text, jsonb, text, boolean) from public, anon;
revoke all on function public.delete_service_package(text, text) from public, anon;

grant execute on function public.admin_service_catalog() to authenticated;
grant execute on function public.create_service(text, text, numeric, text, boolean) to authenticated;
grant execute on function public.update_service(text, text, text, numeric, text, boolean) to authenticated;
grant execute on function public.delete_service(text) to authenticated;
grant execute on function public.create_service_package(text, text, text, numeric, integer, integer, text, jsonb, text, boolean) to authenticated;
grant execute on function public.update_service_package(text, text, text, text, numeric, integer, integer, text, jsonb, text, boolean) to authenticated;
grant execute on function public.delete_service_package(text, text) to authenticated;

-- ============================================================================
-- §10  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================
do $$
declare
  v_row    record;
  v_live   record;
  v_ok     boolean;
  v_norm   text;
begin
  for v_row in
    select * from (values
      ('public.admin_service_catalog()',                                                              'jsonb', 's'),
      ('public.create_service(text,text,numeric,text,boolean)',                                       'jsonb', 'v'),
      ('public.update_service(text,text,text,numeric,text,boolean)',                                  'jsonb', 'v'),
      ('public.delete_service(text)',                                                                 'jsonb', 'v'),
      ('public.create_service_package(text,text,text,numeric,integer,integer,text,jsonb,text,boolean)', 'jsonb', 'v'),
      ('public.update_service_package(text,text,text,text,numeric,integer,integer,text,jsonb,text,boolean)', 'jsonb', 'v'),
      ('public.delete_service_package(text,text)',                                                    'jsonb', 'v')
    ) as t(sig, ret, vol)
  loop
    if to_regprocedure(v_row.sig) is null then
      raise exception '§10 failed: % does not exist.', v_row.sig;
    end if;

    select p.prosecdef,
           p.provolatile,
           format_type(p.prorettype, null) as rettype,
           p.proconfig,
           p.prosrc,
           (select r.rolname from pg_roles r where r.oid = p.proowner) as owner
      into v_live
    from pg_proc p
    where p.oid = v_row.sig::regprocedure;

    if v_live.owner is null or v_live.owner <> 'postgres' then
      raise exception '§10 failed: % must be owned by postgres, found %.', v_row.sig, coalesce(v_live.owner, 'NULL');
    end if;
    if not v_live.prosecdef then
      raise exception '§10 failed: % must be SECURITY DEFINER.', v_row.sig;
    end if;
    if v_live.rettype <> v_row.ret then
      raise exception '§10 failed: % must return %, found %.', v_row.sig, v_row.ret, v_live.rettype;
    end if;
    if v_live.provolatile::text <> v_row.vol then
      raise exception '§10 failed: % must be % (found volatility %).',
        v_row.sig, case v_row.vol when 's' then 'STABLE' else 'VOLATILE' end, v_live.provolatile;
    end if;

    select exists (select 1 from unnest(v_live.proconfig) as cfg where cfg = 'search_path=""')
      into v_ok;
    if not coalesce(v_ok, false) then
      raise exception '§10 failed: % must set an empty search_path. Actual proconfig: %.',
        v_row.sig, coalesce(v_live.proconfig::text, 'NULL');
    end if;

    v_norm := pg_temp.norm_sql(v_live.prosrc);
    if v_norm is null then
      raise exception '§10 failed: could not read the body of %.', v_row.sig;
    end if;
    if v_norm not like '%public.has_admin_access()%' then
      raise exception '§10 failed: % must authorize with public.has_admin_access().', v_row.sig;
    end if;
    if v_norm not like '%errcode = ''42501''%' then
      raise exception '§10 failed: % must raise SQLSTATE 42501 for unauthorized callers.', v_row.sig;
    end if;

    if (
         position('insert into' in v_norm) > 0
         and position('public.has_admin_access()' in v_norm) > position('insert into' in v_norm)
       )
       or (
         position('update public.' in v_norm) > 0
         and position('public.has_admin_access()' in v_norm) > position('update public.' in v_norm)
       )
       or (
         position('delete from' in v_norm) > 0
         and position('public.has_admin_access()' in v_norm) > position('delete from' in v_norm)
       ) then
      raise exception '§10 failed: % must check public.has_admin_access() before it writes.', v_row.sig;
    end if;

    -- must never reach into category data or personal information
    if v_norm like '%public.categories%'
       or v_norm like '%public.profiles%'
       or v_norm like '%public.orders%'
       or v_norm like '%public.owner_accounts%'
       or v_norm like '%public.admin_accounts%'
       or v_norm like '%public.admin_applications%'
       or v_norm like '%auth.%' then
      raise exception '§10 failed: % must not reference category data or personal information.', v_row.sig;
    end if;

    if v_row.sig like 'public.create_service(%'
       or v_row.sig like 'public.update_service(%'
       or v_row.sig like 'public.create_service_package(%'
       or v_row.sig like 'public.update_service_package(%' then
      if v_norm not like '%already exists%' then
        raise exception '§10 failed: % must reject a duplicate name.', v_row.sig;
      end if;
      if v_norm not like '%errcode = ''23505''%' then
        raise exception '§10 failed: % must raise SQLSTATE 23505 for a duplicate name.', v_row.sig;
      end if;
    end if;

    if v_row.sig like 'public.delete_service(%' then
      if v_norm not like '%from public.service_packages%' or v_norm not like '%errcode = ''23503''%' then
        raise exception '§10 failed: % must refuse to delete a service that still has packages (SQLSTATE 23503).', v_row.sig;
      end if;
    end if;
  end loop;
end;
$$;

-- §10.1  the read function reads the two catalog tables and is strictly read-only
do $$
declare
  v_norm   text;
  v_padded text;
begin
  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p
  where p.oid = 'public.admin_service_catalog()'::regprocedure;

  if v_norm not like '%from public.services%' or v_norm not like '%public.service_packages%' then
    raise exception '§10.1 failed: the catalog reader must read public.services and public.service_packages.';
  end if;

  v_padded := ' ' || v_norm || ' ';
  if v_padded like '% insert %'
     or v_padded like '% update %'
     or v_padded like '% delete %'
     or v_padded like '% truncate %'
     or v_padded like '% alter %'
     or v_padded like '% drop %'
     or v_padded like '% grant %'
     or v_padded like '% create %' then
    raise exception '§10.1 failed: public.admin_service_catalog() must be strictly read-only.';
  end if;
end;
$$;

-- §10.2  the write functions touch only the intended tables
do $$
declare
  v_norm text;
begin
  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.create_service(text,text,numeric,text,boolean)'::regprocedure;
  if v_norm not like '%insert into public.services%' then
    raise exception '§10.2 failed: create_service must insert into public.services.';
  end if;

  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.update_service(text,text,text,numeric,text,boolean)'::regprocedure;
  if v_norm not like '%update public.services set%' then
    raise exception '§10.2 failed: update_service must update public.services.';
  end if;

  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.delete_service(text)'::regprocedure;
  if v_norm not like '%delete from public.services%' then
    raise exception '§10.2 failed: delete_service must delete from public.services.';
  end if;

  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.create_service_package(text,text,text,numeric,integer,integer,text,jsonb,text,boolean)'::regprocedure;
  if v_norm not like '%insert into public.service_packages%' then
    raise exception '§10.2 failed: create_service_package must insert into public.service_packages.';
  end if;

  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.update_service_package(text,text,text,text,numeric,integer,integer,text,jsonb,text,boolean)'::regprocedure;
  if v_norm not like '%update public.service_packages set%' then
    raise exception '§10.2 failed: update_service_package must update public.service_packages.';
  end if;

  select pg_temp.norm_sql(p.prosrc) into v_norm
  from pg_proc p where p.oid = 'public.delete_service_package(text,text)'::regprocedure;
  if v_norm not like '%delete from public.service_packages%' then
    raise exception '§10.2 failed: delete_service_package must delete from public.service_packages.';
  end if;
end;
$$;

-- §10.3  execute is granted to authenticated only, never to anon/PUBLIC
do $$
declare
  v_sig  text;
  v_sigs text[] := array[
    'public.admin_service_catalog()',
    'public.create_service(text,text,numeric,text,boolean)',
    'public.update_service(text,text,text,numeric,text,boolean)',
    'public.delete_service(text)',
    'public.create_service_package(text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.update_service_package(text,text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.delete_service_package(text,text)'
  ];
begin
  foreach v_sig in array v_sigs loop
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then
      raise exception '§10.3 failed: authenticated must be able to execute %.', v_sig;
    end if;
    if has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception '§10.3 failed: the anon role must not be able to execute %.', v_sig;
    end if;
  end loop;
end;
$$;

-- §10.4  nothing else changed: no new table, and every policy count is unchanged
do $$
begin
  if to_regclass('public.admin_service_catalog') is not null then
    raise exception '§10.4 failed: this migration must not create a table named public.admin_service_catalog.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'services') <> 2 then
    raise exception '§10.4 failed: the number of policies on public.services changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_packages') <> 2 then
    raise exception '§10.4 failed: the number of policies on public.service_packages changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'categories') <> 2 then
    raise exception '§10.4 failed: the number of policies on public.categories changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') <> 4 then
    raise exception '§10.4 failed: the number of policies on public.profiles changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'orders') <> 2 then
    raise exception '§10.4 failed: the number of policies on public.orders changed.';
  end if;
end;
$$;

-- §10.5  the two case-insensitive unique indexes exist with EXACTLY the intended
--        structure: on the intended table, UNIQUE, valid, NOT partial, with no
--        INCLUDE columns, and with the exact key columns in the exact order — the
--        service index on lower(btrim(name)), the package index on
--        (service_id, lower(btrim(name))). Each key column's real text is read
--        with pg_get_indexdef(rel, n, true), so an index that merely contains the
--        expression somewhere, carries extra key columns, or has a predicate
--        cannot pass.
do $$
declare
  v_row record;
  v_rel oid;
  v_idx record;
  v_i   int;
  v_got text;
begin
  for v_row in
    select * from (values
      ('services_name_lower_key',         'public.services',         array['lower(btrim(name))']),
      ('service_packages_name_lower_key', 'public.service_packages', array['service_id', 'lower(btrim(name))'])
    ) as t(index_name, table_name, expected_keys)
  loop
    v_rel := to_regclass('public.' || v_row.index_name);
    if v_rel is null then
      raise exception '§10.5 failed: the unique index public.% is missing.', v_row.index_name;
    end if;

    select i.indisunique, i.indisvalid, i.indpred, i.indnatts, i.indnkeyatts, i.indrelid
      into v_idx
    from pg_index i
    where i.indexrelid = v_rel;
    if not found then
      raise exception '§10.5 failed: public.% is not an index.', v_row.index_name;
    end if;

    if not coalesce(v_idx.indisunique, false) or not coalesce(v_idx.indisvalid, false) then
      raise exception '§10.5 failed: public.% must be a valid UNIQUE index.', v_row.index_name;
    end if;

    if v_idx.indrelid is distinct from v_row.table_name::regclass then
      raise exception '§10.5 failed: public.% must be an index on %.', v_row.index_name, v_row.table_name;
    end if;

    if v_idx.indpred is not null then
      raise exception '§10.5 failed: public.% must not be a partial index (unexpected predicate "%").',
        v_row.index_name, v_idx.indpred;
    end if;

    -- exact key-column count, and no INCLUDE columns (indnatts = key + included)
    if v_idx.indnkeyatts <> v_idx.indnatts
       or v_idx.indnkeyatts <> array_length(v_row.expected_keys, 1) then
      raise exception '§10.5 failed: public.% must have exactly % key column(s) and no INCLUDE columns (found % key of % total).',
        v_row.index_name, array_length(v_row.expected_keys, 1), v_idx.indnkeyatts, v_idx.indnatts;
    end if;

    -- exact key expression per position, in order
    for v_i in 1 .. v_idx.indnkeyatts loop
      v_got := pg_temp.norm_sql(pg_get_indexdef(v_rel, v_i, true));
      if v_got is distinct from pg_temp.norm_sql(v_row.expected_keys[v_i]) then
        raise exception '§10.5 failed: public.% key column % must be "%", found "%".',
          v_row.index_name, v_i, v_row.expected_keys[v_i], v_got;
      end if;
    end loop;
  end loop;
end;
$$;

-- §10.6  order history can never be cascaded from the catalog
--   public.orders.service_id is a denormalized snapshot column. It must carry NO
--   foreign key to the catalog, so no catalog delete can ever cascade into order
--   history or customer data. This is why delete_service's logic is left as-is.
do $$
declare
  v_fk int;
begin
  if to_regclass('public.orders') is not null then
    select count(*) into v_fk
    from pg_constraint c
    where c.conrelid = 'public.orders'::regclass
      and c.contype = 'f'
      and c.confrelid in ('public.services'::regclass, 'public.service_packages'::regclass);
    if v_fk <> 0 then
      raise exception '§10.6 failed: public.orders must not carry a foreign key to the catalog; order history is a denormalized snapshot.';
    end if;
  end if;
end;
$$;

-- §10.7  every service/package RPC takes the parent service row lock first
--   Proves the concurrency guards are actually in the bodies: each function must
--   contain "from public.services ... for update", i.e. the parent service row is
--   locked before any package row is read or written. The second assertion proves
--   the ORDER: the parent-service FOR UPDATE lock must appear before the FIRST
--   reference to public.service_packages in the body, so no package row can be
--   read or written before the parent service row is locked. The lock is located
--   as the first "for update" that FOLLOWS "from public.services" — not any
--   unrelated FOR UPDATE elsewhere in the body.
do $$
declare
  v_sig  text;
  v_norm text;
  v_svc  int;
  v_rel  int;
  v_lock int;
  v_pkg  int;
  v_sigs text[] := array[
    'public.update_service(text,text,text,numeric,text,boolean)',
    'public.delete_service(text)',
    'public.create_service_package(text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.update_service_package(text,text,text,text,numeric,integer,integer,text,jsonb,text,boolean)',
    'public.delete_service_package(text,text)'
  ];
begin
  foreach v_sig in array v_sigs loop
    select pg_temp.norm_sql(p.prosrc) into v_norm
    from pg_proc p
    where p.oid = v_sig::regprocedure;

    if v_norm not like '%from public.services%for update%' then
      raise exception '§10.7 failed: % must lock the parent service row with "from public.services ... for update".', v_sig;
    end if;

    -- Locate the parent-service lock SPECIFICALLY: the first "for update" that
    -- FOLLOWS "from public.services", never an unrelated FOR UPDATE elsewhere.
    v_svc := position('from public.services' in v_norm);
    if v_svc = 0 then
      raise exception '§10.7 failed: % must read the parent service row from public.services.', v_sig;
    end if;

    v_rel := position('for update' in substring(v_norm from v_svc));
    if v_rel = 0 then
      raise exception '§10.7 failed: % must lock the parent service row with "for update" after "from public.services".', v_sig;
    end if;
    v_lock := v_svc + v_rel - 1;

    v_pkg := position('public.service_packages' in v_norm);
    if v_pkg = 0 then
      raise exception '§10.7 failed: % must reference public.service_packages.', v_sig;
    end if;

    -- The parent-service lock must come before the first package-table reference.
    if v_lock >= v_pkg then
      raise exception '§10.7 failed: % must take the parent-service FOR UPDATE lock before the first reference to public.service_packages.', v_sig;
    end if;
  end loop;
end;
$$;

commit;
