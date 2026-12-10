begin;

-- NexTech public profile reader.
--
-- A visitor who opens /profile/<username> must see the display details the account owner
-- chose to publish - display name, professional title, about, country, city, skills,
-- experience, languages and portfolio links. None of that is readable today: public.profiles
-- is protected by row level security that only lets an account read its own row, and the anon
-- role holds no grant on the table at all. This function is the single, narrow read path.
--
-- Safety notes:
--   * it is SECURITY DEFINER with an empty search_path, so a caller-controlled schema cannot
--     redirect or hijack the lookup;
--   * it reads only the columns it needs (id, username, full_name, country, city, seller_details)
--     into a local variable, and returns one jsonb object (or null) holding ONLY the public
--     display fields. Email, role, avatar_path, timestamps and any other private column are never
--     selected, and the storage path is deliberately omitted because it embeds the account UUID;
--   * it is STABLE and read-only - no row is created, updated or deleted - so the profiles RLS
--     policies, the table grants, the seller capability tables and the storage policies are all
--     left exactly as they are;
--   * it matches the same lower(btrim(username)) key used by
--     profiles_username_normalized_unique_idx and public.is_username_available(text), so one
--     canonical, case-insensitive username always resolves to one profile;
--   * empty fields are dropped with jsonb_strip_nulls, so a caller cannot distinguish a field
--     that was never filled in from one that is simply hidden.

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Apply the NexTech profiles migrations before the public profile migration.';
  end if;
end;
$$;

create or replace function public.public_profile(candidate_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  normalized_username text := lower(btrim(candidate_username));
  profile_row record;
begin
  if normalized_username is null or normalized_username = '' then
    return null;
  end if;

  select
    profile.id,
    profile.username,
    profile.full_name,
    profile.country,
    profile.city,
    profile.seller_details
  into profile_row
  from public.profiles as profile
  where lower(btrim(profile.username)) = normalized_username
  limit 1;

  if profile_row.id is null then
    return null;
  end if;

  return jsonb_strip_nulls(
    jsonb_build_object(
      'display_name', nullif(btrim(coalesce(profile_row.full_name, '')), ''),
      'professional_title', nullif(btrim(coalesce(profile_row.seller_details ->> 'professionalTitle', '')), ''),
      'about', nullif(btrim(coalesce(profile_row.seller_details ->> 'about', '')), ''),
      'country', nullif(btrim(coalesce(profile_row.country, '')), ''),
      'city', nullif(btrim(coalesce(profile_row.city, '')), ''),
      'experience', nullif(btrim(coalesce(profile_row.seller_details ->> 'experience', '')), ''),
      'skills', case
        when jsonb_typeof(profile_row.seller_details -> 'skills') = 'array' then profile_row.seller_details -> 'skills'
        else '[]'::jsonb
      end,
      'languages', case
        when jsonb_typeof(profile_row.seller_details -> 'languages') = 'array' then profile_row.seller_details -> 'languages'
        else '[]'::jsonb
      end,
      'portfolio_links', case
        when jsonb_typeof(profile_row.seller_details -> 'portfolioLinks') = 'array' then profile_row.seller_details -> 'portfolioLinks'
        else '[]'::jsonb
      end
    )
  );
end;
$function$;

revoke all on function public.public_profile(text) from public;
grant execute on function public.public_profile(text) to anon, authenticated;

do $$
begin
  if not has_function_privilege('anon', 'public.public_profile(text)', 'EXECUTE') then
    raise exception 'Anonymous visitors must be able to read a public profile.';
  end if;

  if not has_function_privilege('authenticated', 'public.public_profile(text)', 'EXECUTE') then
    raise exception 'Authenticated users must be able to read a public profile.';
  end if;
end;
$$;

commit;
