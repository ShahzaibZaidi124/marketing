-- ============================================================================
-- NexTech — Adopt the legacy website-development packages
--   20261223125000_adopt_legacy_website_development_packages.sql
--
-- REVIEW ARTIFACT — NOT executed.
--
-- DEPENDS ON: 20261115192000_create_service_catalog.sql (already applied),
--             20261223120000_extend_service_packages.sql (must be applied first).
-- PLACED BEFORE: 20261223130000_seed_official_service_catalog.sql.
--
-- WHY THIS EXISTS
--   The live catalog already contains three website-development packages whose
--   ids are the legacy short keys basic / standard / premium. The official seed
--   migration 20261223130000 inserts the same three packages under prefixed ids
--   (website-development-basic / -standard / -premium). Because the ON CONFLICT
--   keys differ, the seed would insert a SECOND set of rows with the same names,
--   after which 20261223140000 §1c (case-insensitive duplicate-name guard) would
--   abort when it creates service_packages_name_lower_key.
--
--   This migration adopts the three existing rows IN PLACE: it re-keys each row
--   to its official prefixed id and fills the extended attributes (delivery_days,
--   revisions, support_level, features, billing_period, sort_order, description)
--   with the exact approved seed values, keeping the existing name, price and
--   currency (verified against the seed). The seed's ON CONFLICT then matches and
--   inserts nothing for these three packages.
--
-- WHAT THIS MIGRATION DOES NOT DO
--   * no INSERT, no DELETE                          => no rows created or removed
--   * the UPDATE is scoped to service_id = 'website-development' AND the three
--     legacy ids only
--   * It locks the website-development row in public.services but does not modify its data, the landing-page service or its packages,
--     public.profiles, public.orders or any other table
--   * it performs no schema change and no policy change
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  The approved adoption map (values copied verbatim from the seed, L178-192)
-- ============================================================================
create temporary table nextech_wd_adopt (
  legacy_id      text          primary key,
  target_id      text          not null,
  name           text          not null,
  description    text          not null,
  price          numeric(12,2) not null,
  currency       text          not null,
  is_active      boolean       not null,
  delivery_days  integer       not null,
  revisions      integer       not null,
  support_level  text          not null,
  features       jsonb         not null,
  billing_period text          not null,
  sort_order     integer       not null
) on commit drop;

insert into nextech_wd_adopt (
  legacy_id, target_id, name, description, price, currency, is_active,
  delivery_days, revisions, support_level, features, billing_period, sort_order
)
values
  ('basic', 'website-development-basic', 'Basic',
   'A focused first step for a simple business website.',
   5000.00, 'PKR', true, 3, 1, 'Standard',
   jsonb_build_array('1-page responsive website', 'Modern layout', 'Contact section', 'Mobile-friendly'),
   'one_time', 1),
  ('standard', 'website-development-standard', 'Standard',
   'More room for your pages, content and customer enquiries.',
   12000.00, 'PKR', true, 5, 2, 'Priority',
   jsonb_build_array('Up to 5 pages', 'Custom design', 'Contact form', 'Responsive design', 'Basic SEO'),
   'one_time', 2),
  ('premium', 'website-development-premium', 'Premium',
   'A larger website with room for advanced sections and interactions.',
   25000.00, 'PKR', true, 10, 3, 'Highest-priority',
   jsonb_build_array('Up to 10 pages', 'Advanced custom design', 'Animations', 'Contact forms', 'SEO setup', 'Performance optimization'),
   'one_time', 3);

-- ============================================================================
-- §2  Prerequisite guard — fail closed (no service_packages row reads here)
-- ============================================================================
do $$
declare
  v_pair record;
begin
  if to_regclass('public.services') is null then
    raise exception '§2 failed: public.services is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;
  if to_regclass('public.service_packages') is null then
    raise exception '§2 failed: public.service_packages is missing. Apply 20261115192000_create_service_catalog.sql first.';
  end if;

  -- The six extended package columns must exist, i.e. 20261223120000 is applied.
  for v_pair in
    select * from (values
      ('delivery_days'),
      ('revisions'),
      ('support_level'),
      ('features'),
      ('billing_period'),
      ('sort_order')
    ) as t(col)
  loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = 'public.service_packages'::regclass
        and a.attname  = v_pair.col
        and a.attnum   > 0
        and not a.attisdropped
    ) then
      raise exception '§2 failed: public.service_packages.% is missing. Apply 20261223120000_extend_service_packages.sql first.', v_pair.col;
    end if;
  end loop;
end;
$$;

-- ============================================================================
-- §3  Parent-first locking (matches the admin catalog RPCs)
-- ============================================================================
-- Lock the parent services row FIRST, before any read of public.service_packages,
-- so this migration takes the same lock order as the admin RPCs and cannot
-- deadlock against them.
do $$
declare
  v_row     record;
  v_locked  integer := 0;
  v_missing text;
begin
  -- (3a) parent lock first
  perform 1
    from public.services s
   where s.id = 'website-development'
     for update;

  if not found then
    raise exception '§3 failed: service website-development not found in public.services.';
  end if;

  -- (3b) then lock the three expected legacy package rows, ascending id
  for v_row in
    select p.id
      from public.service_packages p
     where p.service_id = 'website-development'
       and p.id in ('basic', 'standard', 'premium')
     order by p.id
       for update
  loop
    v_locked := v_locked + 1;
  end loop;

  -- (3c) exactly three legacy rows must have been locked
  if v_locked <> 3 then
    select string_agg(x.id, ', ' order by x.id)
      into v_missing
      from (values ('basic'), ('standard'), ('premium')) as x(id)
     where not exists (
       select 1 from public.service_packages p
        where p.service_id = 'website-development'
          and p.id = x.id
     );

    raise exception '§3 failed: expected 3 legacy website-development packages (basic, standard, premium) but locked %. Missing: %',
      v_locked, coalesce(v_missing, '(none)');
  end if;
end;
$$;

-- ============================================================================
-- §4  Data guards — run AFTER the parent lock is held
-- ============================================================================
do $$
declare
  v_mismatch text;
  v_conflict text;
begin
  -- (4a) existing name / price / currency must exactly match the approved values
  select string_agg(
           format('id=%s name=%s price=%s currency=%s',
                  p.id, p.name, p.price, p.currency),
           '; ' order by p.id)
    into v_mismatch
    from public.service_packages p
    join nextech_wd_adopt a on a.legacy_id = p.id
   where p.service_id = 'website-development'
     and (p.name     is distinct from a.name
       or p.price    is distinct from a.price
       or p.currency is distinct from a.currency);

  if v_mismatch is not null then
    raise exception '§4 failed: existing legacy row(s) do not match the approved name/price/currency: %', v_mismatch;
  end if;

  -- (4b) no row anywhere may already use a target id
  select string_agg(x.target_id, ', ' order by x.target_id)
    into v_conflict
    from nextech_wd_adopt x
   where exists (
     select 1 from public.service_packages p
      where p.id = x.target_id
   );

  if v_conflict is not null then
    raise exception '§4 failed: target package id(s) already exist: %', v_conflict;
  end if;
end;
$$;

-- ============================================================================
-- §5  In-place adoption — exactly the three rows
-- ============================================================================
do $$
declare
  v_updated integer;
begin
  update public.service_packages p
     set id             = a.target_id,
         description    = a.description,
         is_active      = a.is_active,
         delivery_days  = a.delivery_days,
         revisions      = a.revisions,
         support_level  = a.support_level,
         features       = a.features,
         billing_period = a.billing_period,
         sort_order     = a.sort_order
    from nextech_wd_adopt a
   where p.service_id = 'website-development'
     and p.id = a.legacy_id;

  get diagnostics v_updated = row_count;

  if v_updated <> 3 then
    raise exception '§5 failed: expected to update exactly 3 rows but updated %.', v_updated;
  end if;
end;
$$;

-- ============================================================================
-- §6  Postconditions
-- ============================================================================
do $$
declare
  v_bad text;
  v_cnt integer;
  v_dup text;
begin
  -- (6a) each adopted row must carry the complete approved values
  select string_agg(format('id=%s', a.target_id), ', ' order by a.target_id)
    into v_bad
    from nextech_wd_adopt a
    left join public.service_packages p
      on p.service_id = 'website-development'
     and p.id = a.target_id
   where p.id            is null
      or p.name           is distinct from a.name
      or p.description    is distinct from a.description
      or p.price          is distinct from a.price
      or p.currency       is distinct from a.currency
      or p.is_active      is distinct from a.is_active
      or p.delivery_days  is distinct from a.delivery_days
      or p.revisions      is distinct from a.revisions
      or p.support_level  is distinct from a.support_level
      or p.features       is distinct from a.features
      or p.billing_period is distinct from a.billing_period
      or p.sort_order     is distinct from a.sort_order;

  if v_bad is not null then
    raise exception '§6a failed: adopted package(s) do not match the approved values: %', v_bad;
  end if;

  -- (6b) the legacy ids must no longer exist
  select count(*) into v_cnt
    from public.service_packages
   where service_id = 'website-development'
     and id in ('basic', 'standard', 'premium');

  if v_cnt <> 0 then
    raise exception '§6b failed: % legacy id(s) still present under website-development.', v_cnt;
  end if;

  -- (6c) exactly three website-development packages remain
  select count(*) into v_cnt
    from public.service_packages
   where service_id = 'website-development';

  if v_cnt <> 3 then
    raise exception '§6c failed: expected exactly 3 website-development packages but found %.', v_cnt;
  end if;

  -- (6d) no case-insensitive duplicate names within the service
  select string_agg(x.n, ', ' order by x.n)
    into v_dup
    from (
      select lower(btrim(p.name)) as n
        from public.service_packages p
       where p.service_id = 'website-development'
       group by lower(btrim(p.name))
      having count(*) > 1
    ) x;

  if v_dup is not null then
    raise exception '§6d failed: duplicate package name(s) under website-development: %', v_dup;
  end if;
end;
$$;

do $$
begin
  raise notice '✓ 20261223125000: adopted website-development packages (basic/standard/premium -> website-development-basic/-standard/-premium). No rows inserted or deleted.';
end;
$$;

commit;
