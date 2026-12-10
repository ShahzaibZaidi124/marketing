begin;

-- NexTech public username availability probe.
--
-- The sign-up form asks an anonymous visitor "is this username free?" while they type.
-- The existing public.is_profile_username_taken(text) RPC cannot serve that: it is
-- authenticated-only by design (it excludes the caller's own row) and its migration
-- asserts anonymous users must never execute it. This companion function answers only
-- the single question registration needs - "is this name already used?" - and nothing
-- more.
--
-- Safety notes:
--   * it returns a single boolean and never selects or returns a profile column;
--   * it is SECURITY DEFINER with an empty search_path, so a caller-controlled schema
--     cannot hijack the lookup;
--   * it is STABLE and read-only - accounts are still created only by auth.users and
--     handle_new_user_profile(), so the unique index and its collision-retry protection
--     are left completely untouched;
--   * it matches the same lower(btrim(username)) key that drives
--     profiles_username_normalized_unique_idx, so the client, this probe and the
--     database all agree on one canonical, case-insensitive username.

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Apply the NexTech profiles migrations before the username availability migration.';
  end if;
end;
$$;

create or replace function public.is_username_available(candidate_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  normalized_username text := lower(btrim(candidate_username));
begin
  if normalized_username is null or normalized_username = '' then
    return false;
  end if;

  return not exists (
    select 1
    from public.profiles as profile
    where lower(btrim(profile.username)) = normalized_username
  );
end;
$function$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

do $$
begin
  if not has_function_privilege('anon', 'public.is_username_available(text)', 'EXECUTE') then
    raise exception 'Anonymous users must be able to check username availability during sign-up.';
  end if;

  if not has_function_privilege('authenticated', 'public.is_username_available(text)', 'EXECUTE') then
    raise exception 'Authenticated users must be able to check username availability.';
  end if;
end;
$$;

commit;
