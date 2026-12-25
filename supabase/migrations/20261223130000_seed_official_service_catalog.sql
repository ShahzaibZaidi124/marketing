-- ============================================================================
-- NexTech — Seed the official service catalog (8 services, 24 packages)
--   20261223130000_seed_official_service_catalog.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON: 20261223120000_extend_service_packages.sql (must be applied first),
--             20261115192000_create_service_catalog.sql (already applied).
--
-- WHY THIS EXISTS
--   The eight official NexTech services and their twenty-four packages are
--   defined in src/data/services.js, but the database — the source of truth that
--   public.place-order validates against — was never seeded. With an empty
--   catalog, customers could browse services that could not actually be ordered.
--   This migration inserts the official services and packages as real rows so
--   the browser and the order function finally agree.
--
--   The values are the APPROVED official catalog specification:
--     * base_price of a service equals its Basic package price;
--     * every service is offered by NexTech itself (no seller column exists);
--     * Digital Marketing is billed MONTHLY; every other service is one_time;
--     * every official service is initially seeded with three packages
--       (Basic, Standard and Premium); admins may add further packages;
--     * App Development is a single cross-platform app (Android and iOS);
--     * "Ultimate" is never used and revisions are minor corrections only;
--     * package quantities — Website Development 1 / 5 / 10 pages,
--       E-commerce 10 / 30 / 100 products, UI/UX 2 / 5 / 10 screens,
--       Video Editing 10 minutes / 30 minutes / 1 hour,
--       Content Writing 300 / 700 / 1,200 words,
--       Graphic Design 1 / 3 / 6 designs,
--       Digital Marketing 1 / 2 / 3 platforms with 5 / 10 / 20 posts per month,
--       App Development 3 / 6 / 10 screens.
--
--   NOTE: src/data/services.js (the browser's display/reference module) still
--   carries the earlier feature strings; the database rows seeded here are the
--   authoritative values customers see and order against.
--
-- IDEMPOTENCY / DO-NOT-CLOBBER
--   Both inserts are ON CONFLICT ... DO NOTHING. Re-running the file inserts any
--   official service or package that is missing, but it NEVER overwrites a row
--   that already exists. That is deliberate: once the owner or an approved admin
--   has edited a service or package in the dashboard, re-running the seed must
--   not undo their change. A deliberately deleted official row is re-created on
--   the next run; an edited one is left exactly as the admin left it.
--
--   Package ids are prefixed with their service id (e.g. website-development-basic),
--   so the composite primary key (service_id, id) is unambiguous. No row is ever
--   deleted, and no service's category_id is touched.
--
--   CONSEQUENCE: because existing rows are never rewritten, if an EARLIER version
--   of this seed was ever applied, re-running the corrected file will NOT repair
--   those rows — review and correct them once in the dashboard.
--
-- HOW §4 VALIDATES WITHOUT TOUCHING ADMIN DATA
--   §4 must prove the seed landed its approved values, yet it must never reject a
--   row an owner or admin has intentionally created or edited. It therefore does
--   NOT guess "edited" from timestamps: created_at/updated_at are not treated as
--   an edit detector, because that would rely on trigger behaviour staying fixed
--   forever. Instead §2/§3 record exactly which rows THIS run inserted into two
--   transaction-scoped tables, and §4 validates the approved values only on those
--   rows. A row that already existed (seeded earlier, or created/edited by an
--   admin) is never inspected, so an intentional change can never fail the seed.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO
--   * it creates, drops or alters NO persistent table, NO policy and NO function
--     (the two validation tables in §2/§3 are TEMPORARY and dropped at commit)
--   * it never touches public.categories, public.profiles, public.orders,
--     public.owner_accounts or public.admin_accounts
--   * it performs no DELETE anywhere  => no data loss
--   * it does not add, remove or reorder any other pre-existing catalog row
--
-- HOW TO RUN (manual, later)
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
-- The seed needs every extended column added by the companion migration, on the
-- correct table. All eight are checked explicitly before anything is inserted.
do $$
declare
  v_col record;
begin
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
-- §2  The eight official services
-- ============================================================================
-- nextech_seed_inserted_services collects only the rows this run actually
-- inserted; §4 uses it to validate the seed's own output and nothing else.
create temporary table nextech_seed_inserted_services (
  id text primary key
) on commit drop;

with inserted as (
  insert into public.services (id, name, description, base_price, currency, is_active, billing_period, sort_order)
  values
    ('website-development', 'Website Development',
     'A polished, responsive website built around your business goals and content.',
     5000.00, 'PKR', true, 'one_time', 1),
    ('ecommerce-development', 'E-commerce Development',
     'A clear, customer-friendly online store designed to make shopping simple.',
     10000.00, 'PKR', true, 'one_time', 2),
    ('ui-ux-design', 'UI/UX Design',
     'Thoughtful interface design that makes your product clear and easy to use.',
     3000.00, 'PKR', true, 'one_time', 3),
    ('graphic-design', 'Graphic Design',
     'Clean, on-brand visuals for your business across print and digital.',
     500.00, 'PKR', true, 'one_time', 4),
    ('video-editing', 'Video Editing',
     'Polished editing with clean cuts, sound and colour for your footage.',
     1500.00, 'PKR', true, 'one_time', 5),
    ('digital-marketing', 'Digital Marketing',
     'Ongoing social media marketing billed monthly.',
     5000.00, 'PKR', true, 'monthly', 6),
    ('app-development', 'App Development',
     'One app for Android and iOS, built from a shared cross-platform codebase.',
     10000.00, 'PKR', true, 'one_time', 7),
    ('content-writing', 'Content Writing',
     'Clear, well-structured writing for your website and marketing.',
     300.00, 'PKR', true, 'one_time', 8)
  -- DO NOTHING: an owner/admin edit to a service is never overwritten on re-run.
  on conflict (id) do nothing
  returning id
)
insert into nextech_seed_inserted_services (id)
select id from inserted;

-- ============================================================================
-- §3  The twenty-four official packages (three per service)
-- ============================================================================
-- nextech_seed_inserted_packages collects only the rows this run actually
-- inserted, so §4 never validates a package an admin created or edited.
create temporary table nextech_seed_inserted_packages (
  service_id text not null,
  id         text not null,
  primary key (service_id, id)
) on commit drop;

with inserted as (
  insert into public.service_packages (
    service_id, id, name, description, price, currency, is_active,
    delivery_days, revisions, support_level, features, billing_period, sort_order
  )
  values
    -- Website Development
    ('website-development', 'website-development-basic', 'Basic',
     'A focused first step for a simple business website.',
     5000.00, 'PKR', true, 3, 1, 'Standard',
     jsonb_build_array('1-page responsive website', 'Modern layout', 'Contact section', 'Mobile-friendly'),
     'one_time', 1),
    ('website-development', 'website-development-standard', 'Standard',
     'More room for your pages, content and customer enquiries.',
     12000.00, 'PKR', true, 5, 2, 'Priority',
     jsonb_build_array('Up to 5 pages', 'Custom design', 'Contact form', 'Responsive design', 'Basic SEO'),
     'one_time', 2),
    ('website-development', 'website-development-premium', 'Premium',
     'A larger website with room for advanced sections and interactions.',
     25000.00, 'PKR', true, 10, 3, 'Highest-priority',
     jsonb_build_array('Up to 10 pages', 'Advanced custom design', 'Animations', 'Contact forms', 'SEO setup', 'Performance optimization'),
     'one_time', 3),

    -- E-commerce Development
    ('ecommerce-development', 'ecommerce-development-basic', 'Basic',
     'A small store with the essentials to start selling.',
     10000.00, 'PKR', true, 5, 1, 'Standard',
     jsonb_build_array('Store setup', 'Up to 10 products', 'Product pages', 'Cart', 'Mobile-friendly'),
     'one_time', 1),
    ('ecommerce-development', 'ecommerce-development-standard', 'Standard',
     'A fuller store with accounts and a complete checkout flow.',
     20000.00, 'PKR', true, 10, 2, 'Priority',
     jsonb_build_array('Up to 30 products', 'Custom store design', 'Cart and checkout', 'Order management setup', 'Payment integration where supported', 'Basic SEO'),
     'one_time', 2),
    ('ecommerce-development', 'ecommerce-development-premium', 'Premium',
     'A custom storefront with room for a larger catalogue.',
     40000.00, 'PKR', true, 15, 3, 'Highest-priority',
     jsonb_build_array('Up to 100 products', 'Advanced custom store design', 'Cart and checkout', 'Order management', 'Payment integration where supported', 'Advanced product filters', 'SEO and performance optimization'),
     'one_time', 3),

    -- UI/UX Design
    ('ui-ux-design', 'ui-ux-design-basic', 'Basic',
     'Core screens designed with a clean, modern visual style.',
     3000.00, 'PKR', true, 2, 1, 'Standard',
     jsonb_build_array('2 screen designs', 'Basic wireframes', 'Simple color and typography'),
     'one_time', 1),
    ('ui-ux-design', 'ui-ux-design-standard', 'Standard',
     'A wider set of screens with a starter design system.',
     8000.00, 'PKR', true, 4, 2, 'Priority',
     jsonb_build_array('5 screen designs', 'Custom UI design', 'Interactive prototype', 'Consistent design system'),
     'one_time', 2),
    ('ui-ux-design', 'ui-ux-design-premium', 'Premium',
     'Research, user flows and a full design system for a product.',
     15000.00, 'PKR', true, 7, 3, 'Highest-priority',
     jsonb_build_array('10 screen designs', 'Advanced UI/UX design', 'Interactive prototype', 'Complete design system', 'User flows and wireframes', 'Developer handoff files'),
     'one_time', 3),

    -- Graphic Design
    ('graphic-design', 'graphic-design-basic', 'Basic',
     'A single graphic design delivered as ready-to-use image files.',
     500.00, 'PKR', true, 1, 1, 'Standard',
     jsonb_build_array('1 graphic design', 'PNG and JPG files'),
     'one_time', 1),
    ('graphic-design', 'graphic-design-standard', 'Standard',
     'Three graphic designs delivered with their editable source files.',
     1500.00, 'PKR', true, 2, 2, 'Priority',
     jsonb_build_array('3 graphic designs', 'Source files'),
     'one_time', 2),
    ('graphic-design', 'graphic-design-premium', 'Premium',
     'Six graphic designs with source files and advanced custom work.',
     3000.00, 'PKR', true, 3, 3, 'Highest-priority',
     jsonb_build_array('6 graphic designs', 'Source files', 'Advanced custom designs'),
     'one_time', 3),

    -- Video Editing
    ('video-editing', 'video-editing-basic', 'Basic',
     'A short, clean edit of your footage.',
     1500.00, 'PKR', true, 2, 1, 'Standard',
     jsonb_build_array('Video up to 10 minutes', 'Cutting', 'Trimming', 'Transitions', 'Basic audio adjustment'),
     'one_time', 1),
    ('video-editing', 'video-editing-standard', 'Standard',
     'A longer edit with colour correction and sound mixing.',
     3500.00, 'PKR', true, 3, 2, 'Priority',
     jsonb_build_array('Video up to 30 minutes', 'Advanced transitions', 'Subtitles', 'Background music', 'Color correction'),
     'one_time', 2),
    ('video-editing', 'video-editing-premium', 'Premium',
     'A full edit with advanced grading, sound and captions.',
     10000.00, 'PKR', true, 5, 3, 'Highest-priority',
     jsonb_build_array('Video up to 1 hour', 'Advanced editing', 'Subtitles', 'Sound effects', 'Color grading', 'Professional finishing'),
     'one_time', 3),

    -- Digital Marketing (monthly)
    ('digital-marketing', 'digital-marketing-basic', 'Basic',
     'One social media platform managed with a simple monthly content plan.',
     5000.00, 'PKR', true, 3, 1, 'Standard',
     jsonb_build_array('1 social media platform', '5 posts', 'Basic content plan'),
     'monthly', 1),
    ('digital-marketing', 'digital-marketing-standard', 'Standard',
     'Two platforms managed with a content calendar and audience insight.',
     12000.00, 'PKR', true, 7, 2, 'Priority',
     jsonb_build_array('2 social media platforms', '10 posts', 'Content calendar', 'Audience analysis'),
     'monthly', 2),
    ('digital-marketing', 'digital-marketing-premium', 'Premium',
     'Three platforms managed with an advanced strategy and reporting.',
     25000.00, 'PKR', true, 14, 3, 'Highest-priority',
     jsonb_build_array('3 social media platforms', '20 posts', 'Advanced content strategy', 'Campaign planning', 'Performance report'),
     'monthly', 3),

    -- App Development (cross-platform)
    ('app-development', 'app-development-basic', 'Basic',
     'A small cross-platform app for Android and iOS.',
     10000.00, 'PKR', true, 7, 1, 'Standard',
     jsonb_build_array('Cross-platform app for Android and iOS', 'Up to 3 screens', 'Basic navigation'),
     'one_time', 1),
    ('app-development', 'app-development-standard', 'Standard',
     'A larger app with custom UI, user accounts and backend/API integration.',
     30000.00, 'PKR', true, 14, 2, 'Priority',
     jsonb_build_array('Cross-platform app for Android and iOS', 'Up to 6 screens', 'Custom UI', 'User authentication', 'Database integration', 'API integration'),
     'one_time', 2),
    ('app-development', 'app-development-premium', 'Premium',
     'A full custom app with authentication and backend/API integration.',
     60000.00, 'PKR', true, 25, 3, 'Highest-priority',
     jsonb_build_array('Cross-platform app for Android and iOS', 'Up to 10 screens', 'Advanced UI', 'Authentication', 'Database integration', 'API integration'),
     'one_time', 3),

    -- Content Writing
    ('content-writing', 'content-writing-basic', 'Basic',
     'A short, focused piece of writing.',
     300.00, 'PKR', true, 1, 1, 'Standard',
     jsonb_build_array('1 article up to 300 words', 'Basic proofreading'),
     'one_time', 1),
    ('content-writing', 'content-writing-standard', 'Standard',
     'A longer, researched piece ready for your site.',
     800.00, 'PKR', true, 2, 2, 'Priority',
     jsonb_build_array('1 article up to 700 words', 'SEO-friendly writing', 'Proofreading'),
     'one_time', 2),
    ('content-writing', 'content-writing-premium', 'Premium',
     'An in-depth article with keyword planning and structure.',
     1500.00, 'PKR', true, 3, 3, 'Highest-priority',
     jsonb_build_array('1 article up to 1,200 words', 'Advanced SEO optimization', 'Research', 'Professional editing'),
     'one_time', 3)
  -- DO NOTHING: a package the owner/admin has edited in the dashboard is never
  -- overwritten when the seed is re-run; a missing package is still inserted.
  on conflict (service_id, id) do nothing
  returning service_id, id
)
insert into nextech_seed_inserted_packages (service_id, id)
select service_id, id from inserted;

-- ============================================================================
-- §4  Postconditions — prove the end state, or roll the whole transaction back
-- ============================================================================

-- §4.1  all eight official services exist
--       is_active is deliberately NOT asserted: the owner/admin may have
--       deactivated a service on purpose after it was seeded. Existence only —
--       coverage holds whether the row was seeded now or already present.
do $$
declare
  v_expected text[] := array[
    'website-development', 'ecommerce-development', 'ui-ux-design', 'graphic-design',
    'video-editing', 'digital-marketing', 'app-development', 'content-writing'
  ];
  v_missing text;
begin
  select string_agg(e, ', ')
    into v_missing
  from unnest(v_expected) as e
  where not exists (select 1 from public.services s where s.id = e);

  if v_missing is not null then
    raise exception '§4.1 failed: these official services are missing: %', v_missing;
  end if;
end;
$$;

-- §4.2  all twenty-four official packages exist under their correct service, and
--       each carries a recognised support level and a JSON feature list. Every
--       entry is matched on the (service_id, id) pair, not on the package id
--       alone, so a package bound to the wrong service is caught. Only the
--       official pairs are judged — a package the owner/admin created is never
--       inspected here.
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
  select string_agg(e, ', ')
    into v_missing
  from unnest(v_expected) as e
  where not exists (
    select 1 from public.service_packages p
    where p.service_id = split_part(e, '|', 1)
      and p.id         = split_part(e, '|', 2)
  );

  if v_missing is not null then
    raise exception '§4.2 failed: these official packages are missing or bound to the wrong service: %', v_missing;
  end if;

  if exists (
    select 1 from public.service_packages p
    where p.support_level not in ('Standard', 'Priority', 'Highest-priority')
      and exists (
        select 1 from unnest(v_expected) as e
        where split_part(e, '|', 1) = p.service_id
          and split_part(e, '|', 2) = p.id
      )
  ) then
    raise exception '§4.2 failed: an official package has an unrecognised support level.';
  end if;

  if exists (
    select 1 from public.service_packages p
    where jsonb_typeof(p.features) <> 'array'
      and exists (
        select 1 from unnest(v_expected) as e
        where split_part(e, '|', 1) = p.service_id
          and split_part(e, '|', 2) = p.id
      )
  ) then
    raise exception '§4.2 failed: every official package must carry a JSON array of features.';
  end if;
end;
$$;

-- §4.3  every approved SERVICE value is present on the rows THIS run inserted —
--       name, description, base_price, currency, billing_period, sort_order and
--       is_active. Only the rows recorded in nextech_seed_inserted_services are
--       judged, so a row that already existed (seeded earlier, or created/edited
--       by an owner/admin) is never inspected and an intentional change can never
--       fail the seed.
do $$
declare
  v_bad text;
begin
  with expected as (
    select * from (values
      ('website-development',   'Website Development',
       'A polished, responsive website built around your business goals and content.',
       5000.00::numeric,  'PKR', 'one_time', 1, true),
      ('ecommerce-development', 'E-commerce Development',
       'A clear, customer-friendly online store designed to make shopping simple.',
       10000.00::numeric, 'PKR', 'one_time', 2, true),
      ('ui-ux-design',          'UI/UX Design',
       'Thoughtful interface design that makes your product clear and easy to use.',
       3000.00::numeric,  'PKR', 'one_time', 3, true),
      ('graphic-design',        'Graphic Design',
       'Clean, on-brand visuals for your business across print and digital.',
       500.00::numeric,   'PKR', 'one_time', 4, true),
      ('video-editing',         'Video Editing',
       'Polished editing with clean cuts, sound and colour for your footage.',
       1500.00::numeric,  'PKR', 'one_time', 5, true),
      ('digital-marketing',     'Digital Marketing',
       'Ongoing social media marketing billed monthly.',
       5000.00::numeric,  'PKR', 'monthly',  6, true),
      ('app-development',       'App Development',
       'One app for Android and iOS, built from a shared cross-platform codebase.',
       10000.00::numeric, 'PKR', 'one_time', 7, true),
      ('content-writing',       'Content Writing',
       'Clear, well-structured writing for your website and marketing.',
       300.00::numeric,   'PKR', 'one_time', 8, true)
    ) as t(id, name, description, base_price, currency, billing_period, sort_order, is_active)
  ),
  inserted as (
    select s.*
    from public.services s
    join nextech_seed_inserted_services i on i.id = s.id
  )
  select string_agg(e.id, ', ')
    into v_bad
  from expected e
  join inserted a on a.id = e.id
  where a.name           is distinct from e.name
     or a.description    is distinct from e.description
     or a.base_price     is distinct from e.base_price
     or a.currency       is distinct from e.currency
     or a.billing_period is distinct from e.billing_period
     or a.sort_order     is distinct from e.sort_order
     or a.is_active      is distinct from e.is_active;

  if v_bad is not null then
    raise exception '§4.3 failed: these seeded services do not carry the approved values: %', v_bad;
  end if;
end;
$$;

-- §4.4  every approved PACKAGE value is present on the rows THIS run inserted —
--       name, description, price, currency, delivery_days, revisions,
--       support_level, the exact features JSON array, billing_period, sort_order
--       and is_active. Only the rows recorded in nextech_seed_inserted_packages
--       are judged, so a package an owner/admin created or edited is never
--       inspected and an intentional change can never fail the seed. The features
--       comparison is an exact jsonb equality (jsonb arrays are order-sensitive),
--       so the full approved list is proven, not just its type.
do $$
declare
  v_bad text;
begin
  with expected as (
    select * from (values
      -- Website Development
      ('website-development', 'website-development-basic', 'Basic',
       'A focused first step for a simple business website.',
       5000.00, 'PKR', 3, 1, 'Standard',
       '["1-page responsive website","Modern layout","Contact section","Mobile-friendly"]'::jsonb, 'one_time', 1, true),
      ('website-development', 'website-development-standard', 'Standard',
       'More room for your pages, content and customer enquiries.',
       12000.00, 'PKR', 5, 2, 'Priority',
       '["Up to 5 pages","Custom design","Contact form","Responsive design","Basic SEO"]'::jsonb, 'one_time', 2, true),
      ('website-development', 'website-development-premium', 'Premium',
       'A larger website with room for advanced sections and interactions.',
       25000.00, 'PKR', 10, 3, 'Highest-priority',
       '["Up to 10 pages","Advanced custom design","Animations","Contact forms","SEO setup","Performance optimization"]'::jsonb, 'one_time', 3, true),

      -- E-commerce Development
      ('ecommerce-development', 'ecommerce-development-basic', 'Basic',
       'A small store with the essentials to start selling.',
       10000.00, 'PKR', 5, 1, 'Standard',
       '["Store setup","Up to 10 products","Product pages","Cart","Mobile-friendly"]'::jsonb, 'one_time', 1, true),
      ('ecommerce-development', 'ecommerce-development-standard', 'Standard',
       'A fuller store with accounts and a complete checkout flow.',
       20000.00, 'PKR', 10, 2, 'Priority',
       '["Up to 30 products","Custom store design","Cart and checkout","Order management setup","Payment integration where supported","Basic SEO"]'::jsonb, 'one_time', 2, true),
      ('ecommerce-development', 'ecommerce-development-premium', 'Premium',
       'A custom storefront with room for a larger catalogue.',
       40000.00, 'PKR', 15, 3, 'Highest-priority',
       '["Up to 100 products","Advanced custom store design","Cart and checkout","Order management","Payment integration where supported","Advanced product filters","SEO and performance optimization"]'::jsonb, 'one_time', 3, true),

      -- UI/UX Design
      ('ui-ux-design', 'ui-ux-design-basic', 'Basic',
       'Core screens designed with a clean, modern visual style.',
       3000.00, 'PKR', 2, 1, 'Standard',
       '["2 screen designs","Basic wireframes","Simple color and typography"]'::jsonb, 'one_time', 1, true),
      ('ui-ux-design', 'ui-ux-design-standard', 'Standard',
       'A wider set of screens with a starter design system.',
       8000.00, 'PKR', 4, 2, 'Priority',
       '["5 screen designs","Custom UI design","Interactive prototype","Consistent design system"]'::jsonb, 'one_time', 2, true),
      ('ui-ux-design', 'ui-ux-design-premium', 'Premium',
       'Research, user flows and a full design system for a product.',
       15000.00, 'PKR', 7, 3, 'Highest-priority',
       '["10 screen designs","Advanced UI/UX design","Interactive prototype","Complete design system","User flows and wireframes","Developer handoff files"]'::jsonb, 'one_time', 3, true),

      -- Graphic Design
      ('graphic-design', 'graphic-design-basic', 'Basic',
       'A single graphic design delivered as ready-to-use image files.',
       500.00, 'PKR', 1, 1, 'Standard',
       '["1 graphic design","PNG and JPG files"]'::jsonb, 'one_time', 1, true),
      ('graphic-design', 'graphic-design-standard', 'Standard',
       'Three graphic designs delivered with their editable source files.',
       1500.00, 'PKR', 2, 2, 'Priority',
       '["3 graphic designs","Source files"]'::jsonb, 'one_time', 2, true),
      ('graphic-design', 'graphic-design-premium', 'Premium',
       'Six graphic designs with source files and advanced custom work.',
       3000.00, 'PKR', 3, 3, 'Highest-priority',
       '["6 graphic designs","Source files","Advanced custom designs"]'::jsonb, 'one_time', 3, true),

      -- Video Editing
      ('video-editing', 'video-editing-basic', 'Basic',
       'A short, clean edit of your footage.',
       1500.00, 'PKR', 2, 1, 'Standard',
       '["Video up to 10 minutes","Cutting","Trimming","Transitions","Basic audio adjustment"]'::jsonb, 'one_time', 1, true),
      ('video-editing', 'video-editing-standard', 'Standard',
       'A longer edit with colour correction and sound mixing.',
       3500.00, 'PKR', 3, 2, 'Priority',
       '["Video up to 30 minutes","Advanced transitions","Subtitles","Background music","Color correction"]'::jsonb, 'one_time', 2, true),
      ('video-editing', 'video-editing-premium', 'Premium',
       'A full edit with advanced grading, sound and captions.',
       10000.00, 'PKR', 5, 3, 'Highest-priority',
       '["Video up to 1 hour","Advanced editing","Subtitles","Sound effects","Color grading","Professional finishing"]'::jsonb, 'one_time', 3, true),

      -- Digital Marketing (monthly)
      ('digital-marketing', 'digital-marketing-basic', 'Basic',
       'One social media platform managed with a simple monthly content plan.',
       5000.00, 'PKR', 3, 1, 'Standard',
       '["1 social media platform","5 posts","Basic content plan"]'::jsonb, 'monthly', 1, true),
      ('digital-marketing', 'digital-marketing-standard', 'Standard',
       'Two platforms managed with a content calendar and audience insight.',
       12000.00, 'PKR', 7, 2, 'Priority',
       '["2 social media platforms","10 posts","Content calendar","Audience analysis"]'::jsonb, 'monthly', 2, true),
      ('digital-marketing', 'digital-marketing-premium', 'Premium',
       'Three platforms managed with an advanced strategy and reporting.',
       25000.00, 'PKR', 14, 3, 'Highest-priority',
       '["3 social media platforms","20 posts","Advanced content strategy","Campaign planning","Performance report"]'::jsonb, 'monthly', 3, true),

      -- App Development (cross-platform)
      ('app-development', 'app-development-basic', 'Basic',
       'A small cross-platform app for Android and iOS.',
       10000.00, 'PKR', 7, 1, 'Standard',
       '["Cross-platform app for Android and iOS","Up to 3 screens","Basic navigation"]'::jsonb, 'one_time', 1, true),
      ('app-development', 'app-development-standard', 'Standard',
       'A larger app with custom UI, user accounts and backend/API integration.',
       30000.00, 'PKR', 14, 2, 'Priority',
       '["Cross-platform app for Android and iOS","Up to 6 screens","Custom UI","User authentication","Database integration","API integration"]'::jsonb, 'one_time', 2, true),
      ('app-development', 'app-development-premium', 'Premium',
       'A full custom app with authentication and backend/API integration.',
       60000.00, 'PKR', 25, 3, 'Highest-priority',
       '["Cross-platform app for Android and iOS","Up to 10 screens","Advanced UI","Authentication","Database integration","API integration"]'::jsonb, 'one_time', 3, true),

      -- Content Writing
      ('content-writing', 'content-writing-basic', 'Basic',
       'A short, focused piece of writing.',
       300.00, 'PKR', 1, 1, 'Standard',
       '["1 article up to 300 words","Basic proofreading"]'::jsonb, 'one_time', 1, true),
      ('content-writing', 'content-writing-standard', 'Standard',
       'A longer, researched piece ready for your site.',
       800.00, 'PKR', 2, 2, 'Priority',
       '["1 article up to 700 words","SEO-friendly writing","Proofreading"]'::jsonb, 'one_time', 2, true),
      ('content-writing', 'content-writing-premium', 'Premium',
       'An in-depth article with keyword planning and structure.',
       1500.00, 'PKR', 3, 3, 'Highest-priority',
       '["1 article up to 1,200 words","Advanced SEO optimization","Research","Professional editing"]'::jsonb, 'one_time', 3, true)
    ) as t(service_id, id, name, description, price, currency, delivery_days, revisions, support_level, features, billing_period, sort_order, is_active)
  ),
  inserted as (
    select p.*
    from public.service_packages p
    join nextech_seed_inserted_packages i
      on i.service_id = p.service_id and i.id = p.id
  )
  select string_agg(e.service_id || '|' || e.id, ', ')
    into v_bad
  from expected e
  join inserted a on a.service_id = e.service_id and a.id = e.id
  where a.name           is distinct from e.name
     or a.description    is distinct from e.description
     or a.price          is distinct from e.price
     or a.currency       is distinct from e.currency
     or a.delivery_days  is distinct from e.delivery_days
     or a.revisions      is distinct from e.revisions
     or a.support_level  is distinct from e.support_level
     or a.features       is distinct from e.features
     or a.billing_period is distinct from e.billing_period
     or a.sort_order     is distinct from e.sort_order
     or a.is_active      is distinct from e.is_active;

  if v_bad is not null then
    raise exception '§4.4 failed: these seeded packages do not carry the approved values: %', v_bad;
  end if;
end;
$$;

-- §4.5  The seed adds no policy of its own, so the checks below only guard that it
--       did not disturb the access rules the earlier catalog / access migrations
--       established.
--
--       The expected counts (services = 2, service_packages = 2, orders = 2) were
--       confirmed against the ACTUAL database before execution, so these guards
--       check the live policy set against a verified expectation rather than an
--       unverified assumption.
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'services') <> 2 then
    raise exception '§4.5 failed: the number of policies on public.services changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_packages') <> 2 then
    raise exception '§4.5 failed: the number of policies on public.service_packages changed.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'orders') <> 2 then
    raise exception '§4.5 failed: the number of policies on public.orders changed.';
  end if;
end;
$$;

commit;
