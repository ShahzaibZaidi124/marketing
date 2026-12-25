-- ============================================================================
-- NexTech — Read-only Admin Service Packages Directory RPC
--   20261223150000_add_admin_service_packages_directory.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261124120000_add_admin_access.sql         (already applied),
--             20261223120000_extend_service_packages.sql (must be applied first).
--
-- WHY THIS EXISTS
--   The Admin "Services" screen manages services AND their packages. The already
--   applied public.admin_services_directory() deliberately reads ONLY
--   public.services — its own postcondition forbids the body from mentioning
--   public.service_packages — and an applied migration is never edited in place.
--   So package reading gets its own RPC here.
--
--   public.admin_service_packages_directory() lists every package, including
--   inactive ones, so the dashboard can show and edit them. Like the services
--   directory, an approved admin cannot read inactive packages through RLS — the
--   only SELECT policy exposes packages of ACTIVE services that are themselves
--   active — so the read happens on the server, through a SECURITY DEFINER
--   function owned by postgres with an empty search_path, gated by
--   public.has_admin_access() and raising SQLSTATE 42501 for anyone else.
--
--   It returns ONLY the catalog display fields the dashboard needs, joined to the
--   owning service's name, ordered by the service order then the package order.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO
--   * it never touches public.profiles, public.orders, public.owner_accounts,
--     public.admin_accounts or public.categories
--   * it creates, drops or alters NO RLS policy, NO table and NO other function
--   * it performs no INSERT / UPDATE / DELETE anywhere  => read-only, no data loss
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

  if to_regclass('public.service_packages') is null then
    raise exception '§1 failed: public.service_packages is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;

  -- The reader joins public.services and orders the result by that table's
  -- sort_order column, so public.services and its sort_order column are real
  -- prerequisites of this migration too (not only service_packages).
  if to_regclass('public.services') is null then
    raise exception '§1 failed: public.services is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;

  if not exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.services'::regclass
      and a.attname  = 'sort_order'
      and a.attnum   > 0
      and not a.attisdropped
  ) then
    raise exception '§1 failed: public.services.sort_order is missing. Apply 20261223120000_extend_service_packages.sql first.';
  end if;

  for v_col in
    select * from (values
      ('features'),
      ('delivery_days'),
      ('revisions'),
      ('support_level'),
      ('billing_period'),
      ('sort_order')
    ) as t(col)
  loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = 'public.service_packages'::regclass
        and a.attname  = v_col.col
        and a.attnum   > 0
        and not a.attisdropped
    ) then
      raise exception '§1 failed: public.service_packages.% is missing. Apply 20261223120000_extend_service_packages.sql first.', v_col.col;
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- §1b  Session-scoped normalizer (lives only inside pg_temp; never persisted)
-- ============================================================================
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
-- §2  public.admin_service_packages_directory() — read-only, gated
-- ============================================================================
create or replace function public.admin_service_packages_directory()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_packages jsonb;
begin
  if not public.has_admin_access() then
    raise exception 'The service packages directory is available to the owner and approved admins only.'
      using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(pkg)), '[]'::jsonb)
    into v_packages
  from (
    select p.service_id,
           s.name as service_name,
           p.id,
           p.name,
           p.description,
           p.price,
           p.currency,
           p.is_active,
           p.delivery_days,
           p.revisions,
           p.support_level,
           p.features,
           p.billing_period,
           p.sort_order
    from public.service_packages p
    join public.services s on s.id = p.service_id
    order by s.sort_order asc, p.sort_order asc, p.name asc, p.id asc
  ) as pkg;

  return v_packages;
end;
$$;

-- ============================================================================
-- §3  Ownership pinning + grants
-- ============================================================================
do $$
declare
  v_owner name;
begin
  select r.rolname
    into v_owner
  from pg_proc p
  join pg_roles r on r.oid = p.proowner
  where p.oid = 'public.admin_service_packages_directory()'::regprocedure;

  if v_owner is null then
    raise exception '§3 failed: could not resolve the owner role of public.admin_service_packages_directory().';
  end if;

  if v_owner <> 'postgres' then
    begin
      execute 'alter function public.admin_service_packages_directory() owner to postgres';
    exception
      when insufficient_privilege then
        raise exception 'Could not transfer ownership of public.admin_service_packages_directory() from % to postgres. Run this migration as the postgres role.', v_owner;
    end;
  end if;
end;
$$;

revoke all on function public.admin_service_packages_directory() from public, anon;
grant execute on function public.admin_service_packages_directory() to authenticated;

-- ============================================================================
-- §4  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================

-- §4.1  shape: exists, zero args, returns jsonb, STABLE, SECURITY DEFINER,
--       owned by postgres, empty search_path
do $$
declare
  v_rec   record;
  v_owner name;
  v_ok    boolean;
begin
  if to_regprocedure('public.admin_service_packages_directory()') is null then
    raise exception '§4.1 failed: public.admin_service_packages_directory() does not exist.';
  end if;

  select p.prosecdef, p.provolatile, p.pronargs, p.prorettype, p.proconfig,
         (select r.rolname from pg_roles r where r.oid = p.proowner) as owner
    into v_rec
  from pg_proc p
  where p.oid = 'public.admin_service_packages_directory()'::regprocedure;

  v_owner := v_rec.owner;

  if v_owner is null or v_owner <> 'postgres' then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must be owned by postgres, found %.', coalesce(v_owner, 'NULL');
  end if;
  if not v_rec.prosecdef then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must be SECURITY DEFINER.';
  end if;
  if v_rec.provolatile <> 's' then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must be STABLE (read-only); found volatility %.', v_rec.provolatile;
  end if;
  if v_rec.pronargs <> 0 then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must take no arguments, found %.', v_rec.pronargs;
  end if;
  if v_rec.prorettype <> 'jsonb'::regtype then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must return jsonb.';
  end if;

  select exists (select 1 from unnest(v_rec.proconfig) as cfg where cfg = 'search_path=""')
    into v_ok;
  if not coalesce(v_ok, false) then
    raise exception '§4.1 failed: public.admin_service_packages_directory() must set an empty search_path. Actual proconfig: %.',
      coalesce(v_rec.proconfig::text, 'NULL');
  end if;
end;
$$;

-- §4.2  authorization + body: gates on has_admin_access()/42501, explicitly reads
--       public.service_packages and joins public.services, references NO other
--       public-schema object and NO personal information, and contains no write
--       or DDL statement
do $$
declare
  v_prosrc  text;
  v_norm    text;
  v_padded  text;
  v_ref     text;
  -- the only public-schema objects this read-only directory may reference: the
  -- table it reads, the table it joins for the service name, and the auth gate
  v_allowed text[] := array[
    'public.service_packages',
    'public.services',
    'public.has_admin_access'
  ];
begin
  select p.prosrc into v_prosrc
  from pg_proc p
  where p.oid = 'public.admin_service_packages_directory()'::regprocedure;

  if v_prosrc is null then
    raise exception '§4.2 failed: could not read the body of public.admin_service_packages_directory().';
  end if;

  v_norm   := pg_temp.norm_sql(v_prosrc);
  v_padded := ' ' || v_norm || ' ';

  if v_norm not like '%public.has_admin_access()%' then
    raise exception '§4.2 failed: public.admin_service_packages_directory() must authorize with public.has_admin_access().';
  end if;
  if v_norm not like '%errcode = ''42501''%' then
    raise exception '§4.2 failed: public.admin_service_packages_directory() must raise SQLSTATE 42501 for unauthorized callers.';
  end if;
  if v_norm not like '%from public.service_packages%' then
    raise exception '§4.2 failed: the packages directory must be read from public.service_packages.';
  end if;
  if v_norm not like '%join public.services%' then
    raise exception '§4.2 failed: the packages directory must join public.services for the owning service''s name.';
  end if;

  -- Allowlist: EVERY "public.<name>" reference in the normalized body must be one
  -- of the two catalog tables or the authorization gate. Checking the whole set of
  -- references (not a hard-coded denylist) is what makes the claim above exact: the
  -- function reads only public.service_packages joined to public.services and
  -- touches no other public-schema object.
  for v_ref in
    select distinct match_parts[1]
    from regexp_matches(
      v_norm,
      '(public\.[a-z0-9_]+)',
      'g'
    ) as matches(match_parts)
  loop
    if not (v_ref = any (v_allowed)) then
      raise exception '§4.2 failed: unexpected public schema reference "%" in public.admin_service_packages_directory().',
        v_ref;
    end if;
  end loop;

  if v_norm like '%public.categories%'
     or v_norm like '%public.profiles%'
     or v_norm like '%public.orders%'
     or v_norm like '%public.owner_accounts%'
     or v_norm like '%public.admin_accounts%'
     or v_norm like '%public.admin_applications%'
     or v_norm like '%client_id%'
     or v_norm like '%order_description%'
     or v_norm like '%requirements%'
     or v_norm like '%encrypted_password%'
     or v_norm like '%auth.%' then
    raise exception '§4.2 failed: public.admin_service_packages_directory() must not reference category data or personal information.';
  end if;

  if v_padded like '% insert %'
     or v_padded like '% update %'
     or v_padded like '% delete %'
     or v_padded like '% truncate %'
     or v_padded like '% alter %'
     or v_padded like '% drop %'
     or v_padded like '% grant %'
     or v_padded like '% create %' then
    raise exception '§4.2 failed: public.admin_service_packages_directory() must be strictly read-only.';
  end if;
end;
$$;

-- §4.3  execute is granted to authenticated only, never to anon
do $$
begin
  if not has_function_privilege('authenticated', 'public.admin_service_packages_directory()', 'EXECUTE') then
    raise exception '§4.3 failed: authenticated must be able to execute public.admin_service_packages_directory().';
  end if;
  if has_function_privilege('anon', 'public.admin_service_packages_directory()', 'EXECUTE') then
    raise exception '§4.3 failed: the anon role must not be able to execute public.admin_service_packages_directory().';
  end if;
end;
$$;

-- §4.4  nothing else changed: no new table, and every policy count is unchanged
do $$
begin
  if to_regclass('public.admin_service_packages_directory') is not null then
    raise exception '§4.4 failed: this migration must not create a table named public.admin_service_packages_directory.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'services') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.services changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_packages') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.service_packages changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'categories') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.categories changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'orders') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.orders changed.';
  end if;
end;
$$;

commit;
