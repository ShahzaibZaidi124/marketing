-- Username collision safety for new signups.
--
-- public.handle_new_user_profile() previously copied the client username straight
-- into public.profiles.username, which is guarded by TWO unique constraints:
--   * profiles_username_key                    (username text unique)
--   * profiles_username_normalized_unique_idx  (lower(btrim(username)) ...)
-- The insert's ON CONFLICT (id) covers only the primary key, so a duplicate
-- username raised 23505 and rolled back the whole auth.users insert
-- (POST /auth/v1/signup). Two different users choosing the same name therefore failed.
--
-- Fix: keep the user's chosen username whenever it is free, otherwise assign a
-- bounded, unique suffix and retry - catching the real 23505 even under a concurrent
-- signup race. Normalization stays lower(btrim(...)) so the stored value always
-- satisfies the case-insensitive index. Both username constraints raise the same
-- unique_violation, so a single handler covers both.
--
-- The supplied username is validated and normalized on the server: it is trimmed and
-- lowercased, then kept only when it satisfies the same rule the frontend enforces
-- (^[a-z0-9_]{3,20}$). Missing or invalid names fall back to a generated one, so every
-- candidate - the chosen name, every collision suffix and the UUID-derived fallback -
-- satisfies that rule and stays within 20 characters. If every bounded attempt still
-- collides, the function raises a clear exception instead of inserting a duplicate.
--
-- This migration ONLY replaces the trigger function body. The table, both unique
-- constraints, the indexes, the RLS policies and every existing profile row
-- (ids, usernames, roles, seller details) are left untouched. The existing trigger
-- on_auth_user_created_profile keeps pointing at this function.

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
  -- Server-side validation. Keep the chosen name only when it satisfies the same
  -- rule the frontend enforces (^[a-z0-9_]{3,20}$); anything missing, too short, too
  -- long or containing other characters becomes NULL and falls back to a generated name.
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
  -- rolls back only this sub-block, so the next candidate can be tried. The unique
  -- index is the arbiter, which keeps concurrent signups safe without a lock.
  for attempt in 1..12 loop
    begin
      insert into public.profiles (id, email, full_name, username, role, seller_details)
      values (
        new.id,
        new.email,
        coalesce(new.raw_user_meta_data ->> 'full_name', ''),
        candidate,
        case
          when new.raw_user_meta_data ->> 'role' = 'seller' then 'seller'
          else 'customer'
        end,
        case
          when jsonb_typeof(new.raw_user_meta_data -> 'seller_details') = 'object'
            then coalesce(new.raw_user_meta_data -> 'seller_details', '{}'::jsonb)
          else '{}'::jsonb
        end
      )
      on conflict (id) do update
        set email = excluded.email,
            full_name = excluded.full_name;
      -- The id-conflict path never writes username or role, so an existing
      -- profile's username and role are always preserved.
      return new;                       -- success: stop retrying
    exception when unique_violation then
      -- Deterministic next candidate. The hex suffix grows with each attempt while
      -- the base is trimmed to make room, so `base || '_' || suffix` is always
      -- between 3 and 20 characters. Suffix length is capped at 18 so the base never
      -- loses its whole budget; an 18-character hex slice of the UUID (72 bits) keeps
      -- the fallback collision-resistant.
      suffix_len := least(18, 3 + attempt);
      candidate := left(coalesce(base_username, 'u'), 20 - 1 - suffix_len)
                   || '_' || left(id_token, suffix_len);
    end;
  end loop;

  -- Every bounded, deterministic candidate was already taken. Fail loudly rather
  -- than inserting a duplicate username.
  raise exception 'Could not assign a unique profile username for user % after 12 attempts.', new.id;
end;
$$;

-- Postconditions - fail closed if the safety net or the existing uniqueness
-- guarantees are not in place. This block never alters constraints or indexes.
do $$
begin
  if to_regprocedure('public.handle_new_user_profile()') is null then
    raise exception 'handle_new_user_profile() was not created.';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_username_key'
  ) then
    raise exception 'The profiles_username_key unique constraint is missing; it must not be dropped.';
  end if;

  if to_regclass('public.profiles_username_normalized_unique_idx') is null then
    raise exception 'The case-insensitive username index is missing; it must not be dropped.';
  end if;
end;
$$;

-- Rollback (run manually to restore the pre-fix behaviour; the no-retry body made
-- signups fail with 23505 whenever the chosen username was already taken):
--
--   create or replace function public.handle_new_user_profile()
--   returns trigger
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   begin
--     insert into public.profiles (id, email, full_name, username, role, seller_details)
--     values (
--       new.id,
--       new.email,
--       coalesce(new.raw_user_meta_data ->> 'full_name', ''),
--       nullif(lower(new.raw_user_meta_data ->> 'username'), ''),
--       case
--         when new.raw_user_meta_data ->> 'role' = 'seller' then 'seller'
--         else 'customer'
--       end,
--       case
--         when jsonb_typeof(new.raw_user_meta_data -> 'seller_details') = 'object'
--           then coalesce(new.raw_user_meta_data -> 'seller_details', '{}'::jsonb)
--         else '{}'::jsonb
--       end
--     )
--     on conflict (id) do update
--       set email = excluded.email,
--           full_name = excluded.full_name;
--
--     return new;
--   end;
--   $$;
