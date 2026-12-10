begin;

-- Remove the NexTech public profile RPC.
--
-- The public profile feature (the /profile/<username> page) has been removed from the
-- application and no frontend or database object calls public.public_profile(text) any
-- more. This migration closes the database surface that backed it:
--
--   * both anon and authenticated lose EXECUTE, so the endpoint can never be reached
--     again even if a stale client still tries to call it;
--   * the function itself is dropped, so no dormant SECURITY DEFINER code path is left
--     behind.
--
-- Scope / safety:
--   * this touches ONLY the public.public_profile(text) function. It does not drop or
--     alter the public.profiles table, its columns or its row data;
--   * it does not change any row level security policy, table grant, storage policy or
--     authentication setting, so every other feature keeps its current permissions;
--   * public.is_username_available(text) and every other function are untouched;
--   * both steps are guarded with to_regprocedure, so the migration is a safe no-op if
--     the public profile migration was never applied.

do $$
begin
  if to_regprocedure('public.public_profile(text)') is null then
    raise notice 'public.public_profile(text) is not present; nothing to remove.';
    return;
  end if;

  execute 'revoke all on function public.public_profile(text) from public';
  execute 'revoke all on function public.public_profile(text) from anon';
  execute 'revoke all on function public.public_profile(text) from authenticated';
  execute 'drop function public.public_profile(text)';
end;
$$;

do $$
begin
  if to_regprocedure('public.public_profile(text)') is not null then
    raise exception 'public.public_profile(text) still exists after removal.';
  end if;

  if exists (
    select 1
    from pg_proc as proc
    join pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'public_profile'
  ) then
    raise exception 'A public.public_profile overload still exists after removal.';
  end if;
end;
$$;

commit;
