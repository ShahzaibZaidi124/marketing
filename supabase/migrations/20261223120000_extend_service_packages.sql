-- ============================================================================
-- NexTech — Extend the service catalog with package/plan attributes
--   20261223120000_extend_service_packages.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261115192000_create_service_catalog.sql (already applied),
--             20261125200000_add_service_categories.sql (already applied).
--
-- WHY THIS EXISTS
--   The eight official NexTech services ship three packages each (Basic /
--   Standard / Premium) and each package carries more than a name and a price:
--   a delivery time, a number of revision rounds, a support level and a list of
--   included features. Digital Marketing is billed monthly instead of once.
--   None of that is representable yet — public.service_packages only has name,
--   description, price, currency and is_active — so the browser could never show
--   a package that matched what is ordered.
--
--   This migration adds ONLY new columns, with safe defaults, to the two catalog
--   tables:
--
--     public.services
--       + billing_period  'one_time' | 'monthly'   (service-level default label)
--       + sort_order      integer                  (stable catalog ordering)
--
--     public.service_packages
--       + delivery_days   integer >= 0             (working days to deliver)
--       + revisions       integer 0..3             (minor revision rounds)
--       + support_level   'Standard' | 'Priority' | 'Highest-priority'
--       + features        jsonb array of strings   (what the package includes)
--       + billing_period  'one_time' | 'monthly'   (monthly for Digital Marketing)
--       + sort_order      integer                  (Basic < Standard < Premium)
--
--   Every column is NOT NULL with a default, so existing rows (if any) stay
--   valid and no data is rewritten: this is a purely additive schema change.
--   It does NOT seed any rows — the official catalog is inserted by the
--   companion seed migration 20261223130000_seed_official_service_catalog.sql.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO
--   * it creates, drops or alters NO table, NO policy and NO function
--   * it performs no INSERT / UPDATE / DELETE  => no data change
--   * it never touches public.categories, public.profiles, public.orders,
--     public.owner_accounts or public.admin_accounts
--   * it never touches the migration so far shipped admin RPCs
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
-- The catalog tables must exist and must NOT already carry any of the eight new
-- columns. All eight are checked, each on its correct table, before anything runs.
do $$
declare
  v_pair record;
begin
  if to_regclass('public.services') is null then
    raise exception '§1 failed: public.services is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;
  if to_regclass('public.service_packages') is null then
    raise exception '§1 failed: public.service_packages is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;

  for v_pair in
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
    if exists (
      select 1 from pg_attribute a
      where a.attrelid = ('public.' || v_pair.tbl)::regclass
        and a.attname  = v_pair.col
        and a.attnum   > 0
        and not a.attisdropped
    ) then
      raise exception '§1 failed: public.%.% already exists. Inspect it before applying this migration.',
        v_pair.tbl, v_pair.col;
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- §2  Additive columns on public.services
-- ============================================================================
alter table public.services
  add column billing_period text not null default 'one_time'
    check (billing_period in ('one_time', 'monthly'));

alter table public.services
  add column sort_order integer not null default 0
    check (sort_order >= 0);

-- ============================================================================
-- §3  Additive columns on public.service_packages
-- ============================================================================
alter table public.service_packages
  add column delivery_days integer not null default 0
    check (delivery_days >= 0);

alter table public.service_packages
  add column revisions integer not null default 0
    check (revisions >= 0 and revisions <= 3);

alter table public.service_packages
  add column support_level text not null default 'Standard'
    check (support_level in ('Standard', 'Priority', 'Highest-priority'));

alter table public.service_packages
  add column features jsonb not null default '[]'::jsonb
    check (jsonb_typeof(features) = 'array');

alter table public.service_packages
  add column billing_period text not null default 'one_time'
    check (billing_period in ('one_time', 'monthly'));

alter table public.service_packages
  add column sort_order integer not null default 0
    check (sort_order >= 0);

-- ============================================================================
-- §4  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================

-- §4.1  every new column exists with the reviewed type and NOT NULL
do $$
declare
  v_pair   record;
  v_type   text;
  v_notnull boolean;
begin
  for v_pair in
    select * from (values
      ('services',         'billing_period', 'text'),
      ('services',         'sort_order',     'integer'),
      ('service_packages', 'delivery_days',  'integer'),
      ('service_packages', 'revisions',      'integer'),
      ('service_packages', 'support_level',  'text'),
      ('service_packages', 'features',       'jsonb'),
      ('service_packages', 'billing_period', 'text'),
      ('service_packages', 'sort_order',     'integer')
    ) as t(tbl, col, typ)
  loop
    select format_type(a.atttypid, a.atttypmod), a.attnotnull
      into v_type, v_notnull
    from pg_attribute a
    where a.attrelid = ('public.' || v_pair.tbl)::regclass
      and a.attname  = v_pair.col
      and a.attnum   > 0
      and not a.attisdropped;

    if v_type is null then
      raise exception '§4.1 failed: public.%.% is missing.', v_pair.tbl, v_pair.col;
    end if;
    if v_type <> v_pair.typ then
      raise exception '§4.1 failed: public.%.% has type %, expected %.', v_pair.tbl, v_pair.col, v_type, v_pair.typ;
    end if;
    if not v_notnull then
      raise exception '§4.1 failed: public.%.% must be NOT NULL.', v_pair.tbl, v_pair.col;
    end if;
  end loop;
end;
$$;

-- §4.2  the reviewed defaults are present
do $$
declare
  v_pair record;
  v_def  text;
begin
  for v_pair in
    select * from (values
      ('services',         'billing_period', '''one_time''::text'),
      ('services',         'sort_order',     '0'),
      ('service_packages', 'delivery_days',  '0'),
      ('service_packages', 'revisions',      '0'),
      ('service_packages', 'support_level',  '''Standard''::text'),
      ('service_packages', 'features',       '''[]''::jsonb'),
      ('service_packages', 'billing_period', '''one_time''::text'),
      ('service_packages', 'sort_order',     '0')
    ) as t(tbl, col, def)
  loop
    select pg_get_expr(d.adbin, d.adrelid)
      into v_def
    from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = ('public.' || v_pair.tbl)::regclass
      and a.attname = v_pair.col
      and a.attnum  > 0
      and not a.attisdropped;

    if v_def is null then
      raise exception '§4.2 failed: public.%.% has no default.', v_pair.tbl, v_pair.col;
    end if;
    if btrim(v_def) <> v_pair.def then
      raise exception '§4.2 failed: public.%.% has default %, expected %.', v_pair.tbl, v_pair.col, v_def, v_pair.def;
    end if;
  end loop;
end;
$$;

-- §4.3  every allowed-value / shape check is enforced, each located on the
--       correct table AND column: the two billing_period columns, the support
--       level, the revision range, the features array and the three non-negative
--       integer bounds. Each constraint is matched by its catalog binding — right
--       table (conrelid), a column CHECK (contype = 'c') that references ONLY the
--       intended column (conkey), VALIDATED, and with the EXACT reviewed
--       definition — instead of a keyword search, so a same-named or unrelated
--       constraint cannot satisfy it.
do $$
declare
  v_chk  record;
  v_att  int;
  v_ok   boolean;
begin
  for v_chk in
    select * from (values
      ('services',         'billing_period', 'CHECK ((billing_period = ANY (ARRAY[''one_time''::text, ''monthly''::text])))'),
      ('services',         'sort_order',     'CHECK ((sort_order >= 0))'),
      ('service_packages', 'billing_period', 'CHECK ((billing_period = ANY (ARRAY[''one_time''::text, ''monthly''::text])))'),
      ('service_packages', 'support_level',  'CHECK ((support_level = ANY (ARRAY[''Standard''::text, ''Priority''::text, ''Highest-priority''::text])))'),
      ('service_packages', 'revisions',      'CHECK (((revisions >= 0) AND (revisions <= 3)))'),
      ('service_packages', 'features',       'CHECK ((jsonb_typeof(features) = ''array''::text))'),
      ('service_packages', 'delivery_days',  'CHECK ((delivery_days >= 0))'),
      ('service_packages', 'sort_order',     'CHECK ((sort_order >= 0))')
    ) as t(tbl, col, def)
  loop
    select a.attnum
      into v_att
    from pg_attribute a
    where a.attrelid = ('public.' || v_chk.tbl)::regclass
      and a.attname  = v_chk.col
      and a.attnum   > 0
      and not a.attisdropped;

    if v_att is null then
      raise exception '§4.3 failed: public.%.% is missing.', v_chk.tbl, v_chk.col;
    end if;

    select exists (
      select 1
      from pg_constraint c
      where c.conrelid  = ('public.' || v_chk.tbl)::regclass
        and c.contype   = 'c'
        -- bound to this column only (a constraint on another column is rejected)
        and cardinality(c.conkey) = 1
        and c.conkey[1] = v_att
        -- enforced for existing rows and for every future row
        and c.convalidated
        -- and exactly the reviewed definition, nothing wider or narrower.
        -- Compared case-sensitively against PostgreSQL's canonical deparse
        -- (NOT lowercased), so a wrongly cased allowed value (e.g. 'standard'
        -- instead of 'Standard', or 'highest-priority' instead of
        -- 'Highest-priority') cannot pass the equality.
        and btrim(regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g')) = v_chk.def
    ) into v_ok;

    if not coalesce(v_ok, false) then
      raise exception '§4.3 failed: public.%.% must be guarded by a validated column check with the exact reviewed definition %.',
        v_chk.tbl, v_chk.col, v_chk.def;
    end if;
  end loop;
end;
$$;

-- §4.4  nothing else changed: no new table, and every existing policy count is
--       exactly what the earlier catalog / access migrations established
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'services') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.services changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_packages') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.service_packages changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'orders') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.orders changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'categories') <> 2 then
    raise exception '§4.4 failed: the number of policies on public.categories changed.';
  end if;
end;
$$;

commit;
