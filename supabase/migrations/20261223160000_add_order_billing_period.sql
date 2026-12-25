-- ============================================================================
-- NexTech — Record the billing period on every order
--   20261223160000_add_order_billing_period.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261115185300_create_client_orders.sql (already applied).
--
-- WHY THIS EXISTS
--   Digital Marketing packages are billed MONTHLY; every other package is a
--   one-time purchase. Once a customer orders, the order must remember which of
--   the two applied at the time of purchase — the order rows are denormalized
--   snapshots (service_name, package_name, price, currency are all copied in),
--   so the billing period belongs there too. It is copied from the trusted
--   package row by the place-order function, exactly like the price.
--
--   This migration adds ONE column to public.orders:
--       billing_period text not null default 'one_time'
--         check (billing_period in ('one_time', 'monthly'))
--
--   The default keeps every existing order valid and unchanged ('one_time'),
--   so this is a purely additive schema change with no data rewrite.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO
--   * it creates, drops or alters NO table, NO policy and NO function
--   * it performs no INSERT / UPDATE / DELETE  => no data change
--   * it never touches public.services, public.service_packages, public.profiles,
--     public.categories, public.owner_accounts or public.admin_accounts
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
do $$
begin
  if to_regclass('public.orders') is null then
    raise exception '§1 failed: public.orders is missing. Apply 20261115185300_create_client_orders.sql first.';
  end if;

  if exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.orders'::regclass
      and a.attname  = 'billing_period'
      and a.attnum   > 0
      and not a.attisdropped
  ) then
    raise exception '§1 failed: public.orders.billing_period already exists. Inspect it before applying this migration.';
  end if;
end;
$$;

-- ============================================================================
-- §2  Add the column
-- ============================================================================
alter table public.orders
  add column billing_period text not null default 'one_time'
    check (billing_period in ('one_time', 'monthly'));

-- ============================================================================
-- §3  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================

-- §3.1  the column exists with the reviewed type, NOT NULL and default
do $$
declare
  v_type    text;
  v_notnull boolean;
  v_def     text;
begin
  select format_type(a.atttypid, a.atttypmod), a.attnotnull
    into v_type, v_notnull
  from pg_attribute a
  where a.attrelid = 'public.orders'::regclass
    and a.attname  = 'billing_period'
    and a.attnum   > 0
    and not a.attisdropped;

  if v_type is null then
    raise exception '§3.1 failed: public.orders.billing_period is missing.';
  end if;
  if v_type <> 'text' then
    raise exception '§3.1 failed: public.orders.billing_period has type %, expected text.', v_type;
  end if;
  if not v_notnull then
    raise exception '§3.1 failed: public.orders.billing_period must be NOT NULL.';
  end if;

  select pg_get_expr(d.adbin, d.adrelid)
    into v_def
  from pg_attrdef d
  join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
  where d.adrelid = 'public.orders'::regclass
    and a.attname  = 'billing_period'
    and a.attnum   > 0
    and not a.attisdropped;

  if v_def is null then
    raise exception '§3.1 failed: public.orders.billing_period has no default.';
  end if;
  if btrim(v_def) <> '''one_time''::text' then
    raise exception '§3.1 failed: public.orders.billing_period has default %, expected ''one_time''::text.', v_def;
  end if;
end;
$$;

-- §3.2  the allowed-value check is enforced, on billing_period specifically:
--       a column check constraint bound to ONLY public.orders.billing_period, that
--       is VALIDATED, and whose definition is EXACTLY the reviewed list
--       (one_time and monthly, nothing else). The constraint is matched by its
--       column binding and its full normalized definition, not by a keyword search,
--       so an unrelated check constraint that merely mentions "monthly" cannot pass.
do $$
declare
  v_attnum int;
  v_ok     boolean;
begin
  select a.attnum
    into v_attnum
  from pg_attribute a
  where a.attrelid = 'public.orders'::regclass
    and a.attname  = 'billing_period'
    and a.attnum   > 0
    and not a.attisdropped;

  if v_attnum is null then
    raise exception '§3.2 failed: public.orders.billing_period is missing.';
  end if;

  select exists (
    select 1
    from pg_constraint c
    where c.conrelid  = 'public.orders'::regclass
      and c.contype   = 'c'
      -- bound to this column only (a constraint on another column/table is rejected)
      and cardinality(c.conkey) = 1
      and c.conkey[1] = v_attnum
      -- enforced for existing rows and for every future row
      and c.convalidated
      -- and exactly the reviewed allowed-value list, nothing wider. Compared
      -- case-sensitively against PostgreSQL's canonical deparse of the
      -- constraint: the definition text is NOT lowercased, so a wrongly cased
      -- allowed value (e.g. 'One_Time') cannot slip through the equality.
      and btrim(regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g'))
          = 'CHECK ((billing_period = ANY (ARRAY[''one_time''::text, ''monthly''::text])))'
  ) into v_ok;

  if not coalesce(v_ok, false) then
    raise exception '§3.2 failed: public.orders.billing_period must be guarded by a validated column check constraint that allows exactly one_time and monthly.';
  end if;
end;
$$;

-- §3.3  nothing else changed: every existing policy count is unchanged
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'orders') <> 2 then
    raise exception '§3.3 failed: the number of policies on public.orders changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'services') <> 2 then
    raise exception '§3.3 failed: the number of policies on public.services changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_packages') <> 2 then
    raise exception '§3.3 failed: the number of policies on public.service_packages changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') <> 4 then
    raise exception '§3.3 failed: the number of policies on public.profiles changed.';
  end if;
end;
$$;

commit;
