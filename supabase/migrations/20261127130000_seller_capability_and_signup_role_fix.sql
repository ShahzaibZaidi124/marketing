-- ============================================================================
-- NexTech — Corrective signup-role fix + self-service seller capability
--   20261127130000_seller_capability_and_signup_role_fix.sql
--
-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- DEPENDS ON (all already applied):
--   20261114214500_profiles.sql
--   20261115181600_username_case_insensitive_uniqueness.sql
--   20261115193700_protect_profile_roles.sql
--   20261127120000_profile_username_collision_retry.sql
--
-- WHY THIS EXISTS (the 42501 it fixes):
--   The applied 20261127120000 migration made public.handle_new_user_profile() copy the
--   signup metadata role into public.profiles.role, so a signup whose metadata said
--   "seller" inserted role = 'seller'. The role-protection trigger rejects any non-customer
--   role on INSERT with SQLSTATE 42501, so those signups failed:
--
--       42501: New profiles must use the customer role.
--
--   NexTech is a marketplace where ONE account acts as BOTH a buyer and a seller. The fix
--   is NOT to weaken, disable or bypass the role-protection trigger. Instead:
--     * every new profile starts as role = 'customer' (always permitted), and
--     * seller access becomes a SEPARATE capability recorded in its own table and checked
--       server-side, never inferred from profiles.role or from seller_details.
--
-- What this migration does:
--   §1  fail-closed prerequisites: profiles, the role-protection trigger (still SECURITY
--       INVOKER) and both username uniqueness guarantees must be intact, and this
--       migration's own objects must not already exist
--   §2  redefines public.handle_new_user_profile() so it ALWAYS inserts role = 'customer',
--       keeping seller_details, the server-side username validation and the bounded
--       collision retry from 20261127120000
--   §3  public.seller_accounts — the ONLY record of a seller grant
--   §4  backfill: every profile already at role = 'seller' is recorded once in
--       seller_accounts, so existing sellers keep working with no data loss
--   §5  public.grant_seller_access() — the self-service opt-in. SECURITY DEFINER, but it
--       grants only for the CALLER's own verified JWT identity, and only when the account
--       is authenticated, email-confirmed and already has a profile
--   §6  public.has_seller_access() — the server-side capability check the UI gates on
--   §7  grants + RLS: a seller may read only its own grant; role protection, admin/owner
--       access, existing profiles and every existing policy are left untouched
--   §8  postconditions (any failure rolls the whole transaction back)
--
-- What this migration deliberately does NOT do:
--   * it never touches public.nextech_protect_profile_role (the function or its trigger)
--   * it never changes public.profiles.role for any existing row
--   * it never grants seller access from the presence of seller_details
--   * it never drops or recreates a constraint, index, table or policy
--
-- HOW TO RUN (manual, later):
--   Run the ENTIRE file as ONE batch, as the postgres role.
-- ============================================================================

begin;

-- ============================================================================
-- §1  Prerequisite guard — fail closed
-- ============================================================================
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception '§1 failed: public.profiles is missing. Apply the profiles migration first.';
  end if;

  if to_regprocedure('public.handle_new_user_profile()') is null then
    raise exception '§1 failed: public.handle_new_user_profile() is missing. Apply the profiles migration first.';
  end if;

  -- The role-protection trigger must still be present, enabled and SECURITY INVOKER.
  if not exists (
    select 1
    from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'nextech_protect_profile_role'
      and not tgisinternal
      and tgenabled <> 'D'
  ) then
    raise exception '§1 failed: the NexTech profile role protection trigger is missing or disabled.';
  end if;

  if coalesce(
       (select p.prosecdef from pg_proc p where p.oid = to_regprocedure('public.nextech_protect_profile_role()')),
       true
     ) then
    raise exception '§1 failed: profile role protection must remain SECURITY INVOKER.';
  end if;

  -- Both username uniqueness guarantees must still exist.
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_username_key'
  ) then
    raise exception '§1 failed: the profiles_username_key unique constraint is missing; it must not be dropped.';
  end if;

  if to_regclass('public.profiles_username_normalized_unique_idx') is null then
    raise exception '§1 failed: the case-insensitive username index is missing; it must not be dropped.';
  end if;

  -- This migration only ever creates its own objects; it never adopts or overwrites one of
  -- unknown shape.
  if to_regclass('public.seller_accounts') is not null then
    raise exception '§1 failed: public.seller_accounts already exists. Inspect it before applying this migration; it will not be overwritten.';
  end if;

  if to_regprocedure('public.has_seller_access()') is not null then
    raise exception '§1 failed: public.has_seller_access() already exists. Inspect it before applying this migration; it will not be replaced.';
  end if;

  if to_regprocedure('public.grant_seller_access()') is not null then
    raise exception '§1 failed: public.grant_seller_access() already exists. Inspect it before applying this migration; it will not be replaced.';
  end if;
end;
$$;

-- ============================================================================
-- §2  public.handle_new_user_profile() — new profiles are ALWAYS customers
-- ============================================================================
-- Identical to the function from 20261127120000_except_ for the role column: it inserts a
-- literal 'customer' and never reads a role from the signup metadata, so the
-- role-protection trigger always accepts the insert. seller_details, the server-side
-- username validation (3-20 characters, ^[a-z0-9_]{3,20}$) and the bounded 12-attempt
-- collision retry are all preserved unchanged.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The supplied username, normalized the same way as the client and the
  -- profiles_username_normalized_unique_idx index: trimmed and lowercased.
  raw_username text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  -- Server-side validation. Keep the chosen name only when it satisfies the same rule the
  -- frontend enforces (^[a-z0-9_]{3,20}$); anything missing, too short, too long or
  -- containing other characters becomes NULL and falls back to a generated name.
  base_username text := case
    when raw_username ~ '^[a-z0-9_]{3,20}$' then raw_username
    else null
  end;
  -- 32 hex characters derived from the new user's UUID (dashes removed).
  id_token text := replace(new.id::text, '-', '');
  -- First candidate: the validated chosen name, or a <= 20-character UUID-derived
  -- fallback. Both satisfy ^[a-z0-9_]{3,20}$.
  candidate text := coalesce(base_username, 'u_' || left(id_token, 18));
  suffix_len int;
begin
  -- Bounded retry. A unique_violation from EITHER username constraint (the plain
  -- profiles_username_key or the case-insensitive profiles_username_normalized_unique_idx)
  -- rolls back only this sub-block, so the next candidate can be tried. The unique index
  -- is the arbiter, which keeps concurrent signups safe without a lock.
  for attempt in 1..12 loop
    begin
      insert into public.profiles (id, email, full_name, username, role, seller_details)
      values (
        new.id,
        new.email,
        coalesce(new.raw_user_meta_data ->> 'full_name', ''),
        candidate,
        -- Every new profile starts as a customer. The role is NEVER taken from the signup
        -- metadata, so a client can never choose 'seller' and the role-protection trigger
        -- always accepts the insert. Seller access is granted later, separately, through
        -- public.seller_accounts (see §5 / §6).
        'customer',
        case
          when jsonb_typeof(new.raw_user_meta_data -> 'seller_details') = 'object'
            then coalesce(new.raw_user_meta_data -> 'seller_details', '{}'::jsonb)
          else '{}'::jsonb
        end
      )
      on conflict (id) do update
        set email = excluded.email,
            full_name = excluded.full_name;
      -- The id-conflict path never writes username or role, so an existing profile's
      -- username and role are always preserved.
      return new;                       -- success: stop retrying
    exception when unique_violation then
      -- Deterministic next candidate. The hex suffix grows with each attempt while the base
      -- is trimmed to make room, so `base || '_' || suffix` is always between 3 and 20
      -- characters. Suffix length is capped at 18 so the base never loses its whole budget;
      -- an 18-character hex slice of the UUID (72 bits) keeps the fallback
      -- collision-resistant.
      suffix_len := least(18, 3 + attempt);
      candidate := left(coalesce(base_username, 'u'), 20 - 1 - suffix_len)
                   || '_' || left(id_token, suffix_len);
    end;
  end loop;

  -- Every bounded, deterministic candidate was already taken. Fail loudly rather than
  -- inserting a duplicate username.
  raise exception 'Could not assign a unique profile username for user % after 12 attempts.', new.id;
end;
$$;

-- ============================================================================
-- §3  public.seller_accounts — the ONLY record of a seller grant
-- ============================================================================
create table public.seller_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now(),
  note       text check (note is null or char_length(note) <= 500)
);

-- The table is read and written by SECURITY DEFINER functions. Those run as the table
-- owner, so the owner MUST be a role that bypasses RLS (postgres) once RLS is enabled.
-- Pin it explicitly and fail loudly.
do $$
declare
  v_owner name;
begin
  select r.rolname
    into v_owner
  from pg_class c
  join pg_roles r on r.oid = c.relowner
  where c.oid = 'public.seller_accounts'::regclass;

  if v_owner is null then
    raise exception '§3 failed: could not resolve the owner of public.seller_accounts.';
  end if;

  if v_owner <> 'postgres' then
    begin
      execute 'alter table public.seller_accounts owner to postgres';
    exception
      when insufficient_privilege then
        raise exception 'Could not transfer ownership of public.seller_accounts from % to postgres. Run this migration as the postgres role.', v_owner;
    end;
  end if;
end;
$$;

-- ============================================================================
-- §4  Preserve existing sellers — backfill their capability once
-- ============================================================================
-- Every account already at role = 'seller' keeps working: it is recorded once in
-- seller_accounts. This changes no profile row; it only adds the matching capability.
-- ON CONFLICT DO NOTHING makes the backfill idempotent and non-destructive.
insert into public.seller_accounts (user_id, granted_at, note)
select p.id, coalesce(p.created_at, now()), 'Migrated from profiles.role = seller (20261127130000)'
from public.profiles p
where p.role = 'seller'
on conflict (user_id) do nothing;

-- ============================================================================
-- §5  public.grant_seller_access() — self-service opt-in
-- ============================================================================
-- A signed-in, email-confirmed user enables seller access for their OWN account. The
-- function:
--   * is SECURITY DEFINER so it can read auth.users and write seller_accounts;
--   * takes NO user id argument — it always uses auth.uid(), so a client cannot grant
--     seller access to anyone else;
--   * requires the account to be authenticated AND email-confirmed;
--   * requires an existing public.profiles row for that account;
--   * records the grant in seller_accounts. It NEVER reads or trusts seller_details.
-- It is idempotent (ON CONFLICT DO NOTHING) and returns true on success.
create or replace function public.grant_seller_access()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_confirmed timestamptz;
begin
  if v_uid is null then
    raise exception 'You must be signed in to enable seller access.'
      using errcode = '42501';
  end if;

  select coalesce(u.email_confirmed_at, u.confirmed_at)
    into v_confirmed
  from auth.users u
  where u.id = v_uid;

  if v_confirmed is null then
    raise exception 'Confirm your email address before enabling seller access.'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'An account profile is required before enabling seller access.'
      using errcode = '42501';
  end if;

  insert into public.seller_accounts (user_id, granted_at, note)
  values (v_uid, clock_timestamp(), 'Self-service seller opt-in')
  on conflict (user_id) do nothing;

  return true;
end;
$$;

-- ============================================================================
-- §6  public.has_seller_access() — the server-side capability check
-- ============================================================================
-- True only for an account recorded in seller_accounts; false otherwise. It is derived
-- server-side and never from anything the client or seller_details can influence.
create or replace function public.has_seller_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.seller_accounts
    where user_id = (select auth.uid())
  );
$$;

-- Pin both functions to postgres (they must bypass RLS) and fail loudly if not possible.
do $$
declare
  v_sig   text;
  v_sigs  text[] := array['public.grant_seller_access()', 'public.has_seller_access()'];
  v_owner name;
begin
  foreach v_sig in array v_sigs loop
    select r.rolname
      into v_owner
    from pg_proc p
    join pg_roles r on r.oid = p.proowner
    where p.oid = v_sig::regprocedure;

    if v_owner is null then
      raise exception '§6 failed: could not resolve the owner role of %.', v_sig;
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

-- ============================================================================
-- §7  Grants + RLS
-- ============================================================================
alter table public.seller_accounts enable row level security;

revoke all on public.seller_accounts from public, anon, authenticated;
grant select on public.seller_accounts to authenticated;
grant all    on public.seller_accounts to service_role;

-- A seller (or any account) may read only its own grant. There is deliberately no
-- INSERT / UPDATE / DELETE policy, so membership can only be written by §5 running as the
-- table owner.
create policy "Sellers read their own seller account"
  on public.seller_accounts for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on function public.grant_seller_access() from public, anon;
revoke all on function public.has_seller_access() from public, anon;
grant execute on function public.grant_seller_access() to authenticated, service_role;
grant execute on function public.has_seller_access() to authenticated, service_role;

-- ============================================================================
-- §8  Postconditions — prove the end state, or roll everything back
-- ============================================================================

-- §8.1  the trigger function no longer maps a role from the signup metadata
do $$
declare
  v_def text := pg_get_functiondef('public.handle_new_user_profile()'::regprocedure);
begin
  if v_def ~* 'raw_user_meta_data\s*->>\s*''role''' then
    raise exception '§8.1 failed: handle_new_user_profile() still reads a role from the signup metadata.';
  end if;

  if v_def ~* 'then\s+''seller''' then
    raise exception '§8.1 failed: handle_new_user_profile() still assigns the seller role.';
  end if;

  if v_def !~* '''customer''' then
    raise exception '§8.1 failed: handle_new_user_profile() does not insert the customer role.';
  end if;

  -- The username validation and the bounded retry must both survive.
  if v_def !~* 'raw_username ~ ''\^\[a-z0-9_\]\{3,20\}\$''' then
    raise exception '§8.1 failed: handle_new_user_profile() no longer validates the supplied username.';
  end if;

  if v_def !~* 'for attempt in 1\.\.12 loop' then
    raise exception '§8.1 failed: handle_new_user_profile() no longer has its bounded retry.';
  end if;

  if not exists (
    select 1 from pg_proc
    where oid = to_regprocedure('public.handle_new_user_profile()')
      and prosecdef
  ) then
    raise exception '§8.1 failed: handle_new_user_profile() must remain SECURITY DEFINER.';
  end if;
end;
$$;

-- §8.2  the seller_accounts table: ordinary table, RLS on, owned by postgres
do $$
declare
  v_rec record;
begin
  if to_regclass('public.seller_accounts') is null then
    raise exception '§8.2 failed: public.seller_accounts does not exist.';
  end if;

  select c.relkind, c.relrowsecurity, c.relforcerowsecurity,
         (select r.rolname from pg_roles r where r.oid = c.relowner) as owner
    into v_rec
  from pg_class c
  where c.oid = 'public.seller_accounts'::regclass;

  if v_rec.relkind <> 'r' then
    raise exception '§8.2 failed: public.seller_accounts must be an ordinary table.';
  end if;
  if not v_rec.relrowsecurity then
    raise exception '§8.2 failed: row level security is not enabled on public.seller_accounts.';
  end if;
  if v_rec.relforcerowsecurity then
    raise exception '§8.2 failed: FORCE ROW LEVEL SECURITY must not be set on public.seller_accounts.';
  end if;
  if v_rec.owner <> 'postgres' then
    raise exception '§8.2 failed: public.seller_accounts must be owned by postgres, found %.', v_rec.owner;
  end if;
end;
$$;

-- §8.3  grant_seller_access() / has_seller_access(): reviewed shape + behaviour
do $$
declare
  v_sig   text;
  v_sigs  text[] := array['public.grant_seller_access()', 'public.has_seller_access()'];
  v_rec   record;
  v_ok    boolean;
begin
  foreach v_sig in array v_sigs loop
    if to_regprocedure(v_sig) is null then
      raise exception '§8.3 failed: % does not exist.', v_sig;
    end if;

    select p.prosecdef,
           p.prorettype,
           p.proconfig,
           (select r.rolname from pg_roles r where r.oid = p.proowner) as owner
      into v_rec
    from pg_proc p
    where p.oid = v_sig::regprocedure;

    if v_rec.prorettype <> 'boolean'::regtype then
      raise exception '§8.3 failed: % must return boolean.', v_sig;
    end if;
    if v_rec.owner <> 'postgres' then
      raise exception '§8.3 failed: % must be owned by postgres, found %.', v_sig, v_rec.owner;
    end if;
    if not v_rec.prosecdef then
      raise exception '§8.3 failed: % must be SECURITY DEFINER.', v_sig;
    end if;

    select exists (
      select 1 from unnest(v_rec.proconfig) as cfg where cfg = 'search_path=""'
    ) into v_ok;

    if not coalesce(v_ok, false) then
      raise exception '§8.3 failed: % must set an empty search_path. Actual proconfig: %.',
        v_sig, coalesce(v_rec.proconfig::text, 'NULL');
    end if;
  end loop;

  -- has_seller_access() must read the capability table, and grant_seller_access() must
  -- derive the identity from auth.uid() and require a confirmed email — never a role
  -- from the caller and never seller_details.
  if pg_get_functiondef('public.has_seller_access()'::regprocedure) !~* 'seller_accounts' then
    raise exception '§8.3 failed: has_seller_access() does not read public.seller_accounts.';
  end if;

  if pg_get_functiondef('public.grant_seller_access()'::regprocedure) !~* 'auth\.uid\(\)' then
    raise exception '§8.3 failed: grant_seller_access() does not derive the identity from auth.uid().';
  end if;

  if pg_get_functiondef('public.grant_seller_access()'::regprocedure) !~* 'email_confirmed_at' then
    raise exception '§8.3 failed: grant_seller_access() does not require a confirmed email.';
  end if;
end;
$$;

-- §8.4  grants: read-your-own on seller_accounts, execute on both functions, nothing for
--       anon, no write path for authenticated
do $$
declare
  v_priv text;
begin
  if not has_table_privilege('authenticated', 'public.seller_accounts', 'SELECT') then
    raise exception '§8.4 failed: authenticated must be able to SELECT public.seller_accounts.';
  end if;

  foreach v_priv in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    if has_table_privilege('authenticated', 'public.seller_accounts', v_priv) then
      raise exception '§8.4 failed: authenticated must not hold % on public.seller_accounts.', v_priv;
    end if;
  end loop;

  if has_table_privilege('anon', 'public.seller_accounts', 'SELECT')
     or has_table_privilege('anon', 'public.seller_accounts', 'INSERT') then
    raise exception '§8.4 failed: the anon role must have no privileges on public.seller_accounts.';
  end if;

  foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if not has_table_privilege('service_role', 'public.seller_accounts', v_priv) then
      raise exception '§8.4 failed: service_role must hold % on public.seller_accounts.', v_priv;
    end if;
  end loop;

  if not has_function_privilege('authenticated', 'public.has_seller_access()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.grant_seller_access()', 'EXECUTE') then
    raise exception '§8.4 failed: authenticated must be able to EXECUTE has_seller_access() and grant_seller_access().';
  end if;

  if has_function_privilege('anon', 'public.has_seller_access()', 'EXECUTE')
     or has_function_privilege('anon', 'public.grant_seller_access()', 'EXECUTE') then
    raise exception '§8.4 failed: the seller functions must not be executable by anon or PUBLIC.';
  end if;
end;
$$;

-- §8.5  exactly one policy on seller_accounts (SELECT to authenticated), no write policy
do $$
declare
  v_cmd   text;
  v_roles text[];
  v_qual  text;
  v_check text;
begin
  select p.cmd, p.roles::text[], p.qual, p.with_check
    into v_cmd, v_roles, v_qual, v_check
  from pg_policies p
  where p.schemaname = 'public'
    and p.tablename  = 'seller_accounts'
    and p.policyname = 'Sellers read their own seller account';

  if not found then
    raise exception '§8.5 failed: the "Sellers read their own seller account" policy is missing.';
  end if;
  if v_cmd <> 'SELECT' then
    raise exception '§8.5 failed: the seller_accounts policy must be FOR SELECT, found %.', v_cmd;
  end if;
  if v_roles <> array['authenticated'] then
    raise exception '§8.5 failed: the seller_accounts policy must apply to authenticated, found %.', v_roles;
  end if;
  if v_qual is null or v_check is not null then
    raise exception '§8.5 failed: the seller_accounts policy must define only a USING clause.';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'seller_accounts') <> 1 then
    raise exception '§8.5 failed: public.seller_accounts must have exactly one policy.';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'seller_accounts' and cmd <> 'SELECT'
  ) then
    raise exception '§8.5 failed: public.seller_accounts must not have an INSERT/UPDATE/DELETE policy.';
  end if;
end;
$$;

-- §8.6  every existing seller profile now has a matching capability (backfill worked)
do $$
begin
  if exists (
    select 1
    from public.profiles p
    where p.role = 'seller'
      and not exists (select 1 from public.seller_accounts s where s.user_id = p.id)
  ) then
    raise exception '§8.6 failed: an existing seller profile was not migrated into public.seller_accounts.';
  end if;
end;
$$;

-- §8.7  preservation: role protection, username guarantees and existing profiles/policies intact
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'nextech_protect_profile_role'
      and not tgisinternal
      and tgenabled <> 'D'
  ) then
    raise exception '§8.7 failed: the NexTech profile role protection trigger is missing or disabled.';
  end if;

  if coalesce(
       (select p.prosecdef from pg_proc p where p.oid = to_regprocedure('public.nextech_protect_profile_role()')),
       true
     ) then
    raise exception '§8.7 failed: profile role protection must remain SECURITY INVOKER.';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_username_key'
  ) then
    raise exception '§8.7 failed: the profiles_username_key unique constraint is missing.';
  end if;

  if to_regclass('public.profiles_username_normalized_unique_idx') is null then
    raise exception '§8.7 failed: the case-insensitive username index is missing.';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'
      and policyname = 'Users can read their own profile'
  ) = false then
    raise exception '§8.7 failed: the existing "Users can read their own profile" policy is missing.';
  end if;
end;
$$;

commit;

-- ============================================================================
-- AFTER this migration commits (manual, later):
--   1. No Edge Function is required. The browser calls
--        supabase.rpc('grant_seller_access')   (self-service opt-in)
--        supabase.rpc('has_seller_access')     (dashboard gate)
--      Existing sellers were migrated in §4 and keep working unchanged.
--   2. Sanity checks:
--        select count(*) from public.seller_accounts;                 -- includes migrated sellers
--        select p.id, p.role, (s.user_id is not null) as seller_grant
--        from public.profiles p left join public.seller_accounts s on s.user_id = p.id
--        where p.role = 'seller';
-- ============================================================================

-- Rollback (run manually to restore the previous state):
--
--   -- 1. Restore the pre-fix trigger function from 20261127120000 (which mapped the
--   --    signup metadata role). Only do this if you also accept that seller signups will
--   --    fail again with 42501:
--   create or replace function public.handle_new_user_profile()
--   returns trigger language plpgsql security definer set search_path = '' as $$
--   declare
--     raw_username text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
--     base_username text := case when raw_username ~ '^[a-z0-9_]{3,20}$' then raw_username else null end;
--     id_token text := replace(new.id::text, '-', '');
--     candidate text := coalesce(base_username, 'u_' || left(id_token, 18));
--     suffix_len int;
--   begin
--     for attempt in 1..12 loop
--       begin
--         insert into public.profiles (id, email, full_name, username, role, seller_details)
--         values (
--           new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''), candidate,
--           case when new.raw_user_meta_data ->> 'role' = 'seller' then 'seller' else 'customer' end,
--           case when jsonb_typeof(new.raw_user_meta_data -> 'seller_details') = 'object'
--                then coalesce(new.raw_user_meta_data -> 'seller_details', '{}'::jsonb) else '{}'::jsonb end
--         )
--         on conflict (id) do update set email = excluded.email, full_name = excluded.full_name;
--         return new;
--       exception when unique_violation then
--         suffix_len := least(18, 3 + attempt);
--         candidate := left(coalesce(base_username, 'u'), 20 - 1 - suffix_len) || '_' || left(id_token, suffix_len);
--       end;
--     end loop;
--     raise exception 'Could not assign a unique profile username for user % after 12 attempts.', new.id;
--   end;
--   $$;
--
--   -- 2. Drop the additive seller-capability objects (leaves every profile row untouched):
--   drop policy if exists "Sellers read their own seller account" on public.seller_accounts;
--   drop table if exists public.seller_accounts;
--   drop function if exists public.has_seller_access();
--   drop function if exists public.grant_seller_access();
