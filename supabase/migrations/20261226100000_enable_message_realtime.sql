-- REVIEW ARTIFACT — written to disk, NOT executed.
--
-- Enable authenticated Postgres Changes for message INSERT/UPDATE events.
-- The existing SELECT grants and RLS policies remain the authorization boundary:
-- customers can see their own rows, owners can see all rows, and anon has no access.

begin;

do $$
declare
  v_rls_enabled boolean;
  v_message_select_policies integer;
begin
  if to_regclass('public.messages') is null then
    raise exception 'public.messages is missing. Apply the NexTech messaging migration first.';
  end if;

  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'The supabase_realtime publication is missing or Realtime is not enabled.';
  end if;

  select relrowsecurity
    into v_rls_enabled
  from pg_class
  where oid = 'public.messages'::regclass;

  if not coalesce(v_rls_enabled, false) then
    raise exception 'RLS must remain enabled on public.messages before enabling Realtime.';
  end if;

  if not has_table_privilege('authenticated', 'public.messages', 'SELECT') then
    raise exception 'Authenticated users must retain SELECT access to public.messages.';
  end if;

  if has_table_privilege('anon', 'public.messages', 'SELECT') then
    raise exception 'The anon role must not have SELECT access to public.messages.';
  end if;

  select count(*)
    into v_message_select_policies
  from pg_policies
  where schemaname = 'public'
    and tablename = 'messages'
    and cmd = 'SELECT'
    and policyname in (
      'Customers read their own messages',
      'Owners read all messages'
    );

  if v_message_select_policies <> 2 then
    raise exception 'Both existing customer and owner SELECT policies must remain on public.messages.';
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    execute 'alter publication supabase_realtime add table public.messages';
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    raise exception 'public.messages was not added to supabase_realtime.';
  end if;
end;
$$;

commit;
