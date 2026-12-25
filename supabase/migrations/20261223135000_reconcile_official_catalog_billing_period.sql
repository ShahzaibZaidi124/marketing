-- ============================================================================
-- NexTech — Reconcile the official catalog billing periods  (W3)
--   20261223135000_reconcile_official_catalog_billing_period.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261223120000_extend_service_packages.sql        (applied first),
--             20261223130000_seed_official_service_catalog.sql (applied first),
--             20261115192000_create_service_catalog.sql        (already applied).
--
-- PLACEMENT (strictly ordered between the seed and the admin RPCs):
--     20261223120000_extend_service_packages.sql
--     20261223130000_seed_official_service_catalog.sql
--     20261223135000_reconcile_official_catalog_billing_period.sql   <-- this file
--     20261223140000_add_admin_service_management.sql
--     20261223150000_add_admin_service_packages_directory.sql
--     20261223160000_add_order_billing_period.sql
--
-- WHY THIS EXISTS
--   20261223120000 added billing_period as NOT NULL DEFAULT 'one_time' on both
--   public.services and public.service_packages. Any catalog row that already
--   existed before that migration was therefore backfilled to 'one_time' — which
--   is wrong for Digital Marketing (monthly) and for any package whose parent is
--   monthly. The seed (20261223130000) cannot repair this: it inserts with
--   ON CONFLICT DO NOTHING and validates only the rows it inserts itself, and its
--   §4.2 whole-set check never inspects billing_period. This migration
--   reconciles those pre-existing rows to the approved official values.
--
-- WHAT IT CHANGES — and ONLY this
--   * billing_period on the eight official services:
--       digital-marketing -> 'monthly'; the other seven -> 'one_time'
--   * billing_period on the packages belonging to those eight services, so every
--     package equals its parent service's period.
--   Nothing else is written. It never touches public.orders, public.profiles,
--   public.categories, public.owner_accounts or public.admin_accounts. Orders keep
--   their historical billing_period snapshot — a past order is not rewritten.
--
-- SCOPE
--   Restricted to the eight official services and the packages under them. A
--   service or package that does not belong to the official eight is never read
--   for update and never changed.
--
-- IDEMPOTENCY
--   Every write is guarded with IS DISTINCT FROM, so a correct row is never
--   rewritten; re-running the file after it has converged changes nothing and
--   still passes the postconditions. The two temporary tables are ON COMMIT DROP.
--
-- LOCKING
--   Before reading or writing any period, the eight official service rows are
--   locked with the SAME statement the admin RPCs use
--   ("select ... from public.services s where s.id = <id> for update",
--   see 20261223140000 §4/§5/§6), one id at a time in ascending id order. That is
--   the documented RPC lock order — parent service row FIRST, then package rows —
--   so this migration serializes against the RPCs and cannot deadlock with them
--   (or with itself).
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
-- Both catalog tables and both billing_period columns must exist before anything
-- is read, locked or written.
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
      ('service_packages', 'billing_period')
    ) as t(tbl, col)
  loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = ('public.' || v_pair.tbl)::regclass
        and a.attname  = v_pair.col
        and a.attnum   > 0
        and not a.attisdropped
    ) then
      raise exception '§1 failed: public.%.% is missing. Apply 20261223120000_extend_service_packages.sql first.',
        v_pair.tbl, v_pair.col;
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- §2  The approved official periods (source of truth for this migration)
-- ============================================================================
create temporary table nextech_official_service_period (
  service_id      text primary key,
  expected_period text not null
) on commit drop;

insert into nextech_official_service_period (service_id, expected_period)
values
  ('website-development',   'one_time'),
  ('ecommerce-development', 'one_time'),
  ('ui-ux-design',          'one_time'),
  ('graphic-design',        'one_time'),
  ('video-editing',         'one_time'),
  ('digital-marketing',     'monthly'),
  ('app-development',       'one_time'),
  ('content-writing',       'one_time');

-- ============================================================================
-- §3  All eight official services must exist (before any update)
-- ============================================================================
do $$
declare
  v_missing text;
begin
  select string_agg(e.service_id, ', ' order by e.service_id)
    into v_missing
  from nextech_official_service_period e
  where not exists (select 1 from public.services s where s.id = e.service_id);

  if v_missing is not null then
    raise exception '§3 failed: these official services are missing: %', v_missing;
  end if;
end;
$$;

-- ============================================================================
-- §4  All twenty-four official packages must exist (three per official service)
-- ============================================================================
-- Each entry is matched on the (service_id, id) pair, so a package bound to the
-- wrong service counts as missing. The array element is aliased explicitly as
-- x(pair) so every reference below is unambiguous.
do $$
declare
  v_expected text[] := array[
    'website-development|website-development-basic',
    'website-development|website-development-standard',
    'website-development|website-development-premium',
    'ecommerce-development|ecommerce-development-basic',
    'ecommerce-development|ecommerce-development-standard',
    'ecommerce-development|ecommerce-development-premium',
    'ui-ux-design|ui-ux-design-basic',
    'ui-ux-design|ui-ux-design-standard',
    'ui-ux-design|ui-ux-design-premium',
    'graphic-design|graphic-design-basic',
    'graphic-design|graphic-design-standard',
    'graphic-design|graphic-design-premium',
    'video-editing|video-editing-basic',
    'video-editing|video-editing-standard',
    'video-editing|video-editing-premium',
    'digital-marketing|digital-marketing-basic',
    'digital-marketing|digital-marketing-standard',
    'digital-marketing|digital-marketing-premium',
    'app-development|app-development-basic',
    'app-development|app-development-standard',
    'app-development|app-development-premium',
    'content-writing|content-writing-basic',
    'content-writing|content-writing-standard',
    'content-writing|content-writing-premium'
  ];
  v_missing text;
begin
  select string_agg(x.pair, ', ' order by x.pair)
    into v_missing
  from unnest(v_expected) as x(pair)
  where not exists (
    select 1 from public.service_packages p
    where p.service_id = split_part(x.pair, '|', 1)
      and p.id         = split_part(x.pair, '|', 2)
  );

  if v_missing is not null then
    raise exception '§4 failed: these official packages are missing or bound to the wrong service: %', v_missing;
  end if;
end;
$$;

-- ============================================================================
-- §5  Lock the eight official service rows BEFORE any read or write of a period
-- ============================================================================
-- Same statement shape as the admin RPCs ("select ... from public.services for
-- update"), one id at a time in ascending order. Parent-service lock first, then
-- package rows: the uniform RPC lock order, so no deadlock is possible.
do $$
declare
  v_service_id text;
begin
  for v_service_id in
    select service_id from nextech_official_service_period order by service_id
  loop
    perform 1
    from public.services s
    where s.id = v_service_id
    for update;
  end loop;
end;
$$;

-- ============================================================================
-- §6  Change ledger (report only; nothing is written outside §7/§8)
-- ============================================================================
create temporary table nextech_billing_period_change (
  scope      text not null,   -- 'service' | 'package'
  service_id text not null,
  package_id text,            -- null for a service row
  old_period text,
  new_period text not null
) on commit drop;

-- ============================================================================
-- §7  Fix the official services (parent first)
-- ============================================================================
with src as (
  select s.id                    as service_id,
         s.billing_period        as old_period,
         e.expected_period       as new_period
  from public.services s
  join nextech_official_service_period e on e.service_id = s.id
  where s.billing_period is distinct from e.expected_period
),
upd as (
  update public.services s
     set billing_period = src.new_period
    from src
   where s.id = src.service_id
  returning src.service_id, src.old_period, src.new_period
)
insert into nextech_billing_period_change (scope, service_id, package_id, old_period, new_period)
select 'service', service_id, null, old_period, new_period
from upd;

-- ============================================================================
-- §8  Make the packages under those services match their parent (child second)
-- ============================================================================
-- Reads the just-reconciled parent period, so a monthly parent gives monthly
-- packages. Only rows that differ are touched; only billing_period is written.
with src as (
  select p.service_id           as service_id,
         p.id                   as package_id,
         p.billing_period       as old_period,
         s.billing_period       as new_period
  from public.service_packages p
  join public.services s on s.id = p.service_id
  where p.service_id in (select service_id from nextech_official_service_period)
    and p.billing_period is distinct from s.billing_period
),
upd as (
  update public.service_packages p
     set billing_period = src.new_period
    from src
   where p.service_id = src.service_id
     and p.id         = src.package_id
  returning src.service_id, src.package_id, src.old_period, src.new_period
)
insert into nextech_billing_period_change (scope, service_id, package_id, old_period, new_period)
select 'package', service_id, package_id, old_period, new_period
from upd;

-- ============================================================================
-- §9  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================

-- §9.1  all eight official services carry the approved period
do $$
declare
  v_bad text;
begin
  select string_agg(s.id, ', ' order by s.id)
    into v_bad
  from public.services s
  join nextech_official_service_period e on e.service_id = s.id
  where s.billing_period is distinct from e.expected_period;

  if v_bad is not null then
    raise exception '§9.1 failed: these official services do not carry the expected billing period: %', v_bad;
  end if;
end;
$$;

-- §9.2  all twenty-four official packages carry the expected period
--       (their parent service's period) and therefore match their parent.
--       The array element is aliased explicitly as x(pair).
do $$
declare
  v_expected text[] := array[
    'website-development|website-development-basic',
    'website-development|website-development-standard',
    'website-development|website-development-premium',
    'ecommerce-development|ecommerce-development-basic',
    'ecommerce-development|ecommerce-development-standard',
    'ecommerce-development|ecommerce-development-premium',
    'ui-ux-design|ui-ux-design-basic',
    'ui-ux-design|ui-ux-design-standard',
    'ui-ux-design|ui-ux-design-premium',
    'graphic-design|graphic-design-basic',
    'graphic-design|graphic-design-standard',
    'graphic-design|graphic-design-premium',
    'video-editing|video-editing-basic',
    'video-editing|video-editing-standard',
    'video-editing|video-editing-premium',
    'digital-marketing|digital-marketing-basic',
    'digital-marketing|digital-marketing-standard',
    'digital-marketing|digital-marketing-premium',
    'app-development|app-development-basic',
    'app-development|app-development-standard',
    'app-development|app-development-premium',
    'content-writing|content-writing-basic',
    'content-writing|content-writing-standard',
    'content-writing|content-writing-premium'
  ];
  v_bad text;
begin
  select string_agg(x.pair, ', ' order by x.pair)
    into v_bad
  from unnest(v_expected) as x(pair)
  join public.service_packages p
    on p.service_id = split_part(x.pair, '|', 1)
   and p.id         = split_part(x.pair, '|', 2)
  join nextech_official_service_period sp on sp.service_id = p.service_id
  where p.billing_period is distinct from sp.expected_period;

  if v_bad is not null then
    raise exception '§9.2 failed: these official packages do not carry the expected billing period: %', v_bad;
  end if;
end;
$$;

-- §9.3  every package under the eight official services matches its parent
--       service's period (the invariant this migration enforces)
do $$
declare
  v_bad text;
begin
  select string_agg(p.service_id || '|' || p.id, ', ' order by p.service_id, p.id)
    into v_bad
  from public.service_packages p
  join public.services s on s.id = p.service_id
  where p.service_id in (select service_id from nextech_official_service_period)
    and p.billing_period is distinct from s.billing_period;

  if v_bad is not null then
    raise exception '§9.3 failed: these packages disagree with their parent service period: %', v_bad;
  end if;
end;
$$;

-- §9.4  summary notice
do $$
declare
  v_services int;
  v_packages int;
begin
  select count(*) into v_services from nextech_billing_period_change where scope = 'service';
  select count(*) into v_packages from nextech_billing_period_change where scope = 'package';

  if v_services = 0 and v_packages = 0 then
    raise notice 'W3 reconcile: nothing to change — the official catalog already carries the expected billing periods.';
  else
    raise notice 'W3 reconcile: corrected % official service row(s) and % package row(s).', v_services, v_packages;
  end if;
end;
$$;

commit;

-- ============================================================================
-- READ-ONLY DIAGNOSTICS — run SEPARATELY, by hand, before/after the migration.
-- SELECT-only. Do NOT paste these into the same batch as the migration above.
-- ============================================================================
--
-- D1  Dry run — exactly the rows this migration would change, nothing else.
--
--   with expected(service_id, expected_period) as (
--     values ('website-development','one_time'), ('ecommerce-development','one_time'),
--            ('ui-ux-design','one_time'),        ('graphic-design','one_time'),
--            ('video-editing','one_time'),       ('digital-marketing','monthly'),
--            ('app-development','one_time'),     ('content-writing','one_time')
--   )
--   select 'service' as scope, s.id as service_id, null::text as package_id,
--          s.billing_period as current_period, e.expected_period as expected_period
--     from public.services s
--     join expected e on e.service_id = s.id
--    where s.billing_period is distinct from e.expected_period
--   union all
--   select 'package', p.service_id, p.id, p.billing_period, s.billing_period
--     from public.service_packages p
--     join public.services s on s.id = p.service_id
--    where p.service_id in (select service_id from expected)
--      and p.billing_period is distinct from s.billing_period
--    order by scope, service_id, package_id;
--
-- D2  Context / emptiness count.
--
--   select (select count(*) from public.services)         as services,
--          (select count(*) from public.service_packages) as packages;
--
-- D3  Post-flight — MUST return zero rows after the migration.
--
--   with expected(service_id, expected_period) as (
--     values ('website-development','one_time'), ('ecommerce-development','one_time'),
--            ('ui-ux-design','one_time'),        ('graphic-design','one_time'),
--            ('video-editing','one_time'),       ('digital-marketing','monthly'),
--            ('app-development','one_time'),     ('content-writing','one_time')
--   )
--   select 'service' as scope, s.id as id
--     from public.services s
--     join expected e on e.service_id = s.id
--    where s.billing_period is distinct from e.expected_period
--   union all
--   select 'package', p.service_id || '|' || p.id
--     from public.service_packages p
--     join public.services s on s.id = p.service_id
--    where p.service_id in (select service_id from expected)
--      and p.billing_period is distinct from s.billing_period;
