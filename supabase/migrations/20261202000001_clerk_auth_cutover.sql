-- STASH Clerk authentication cutover.
-- Apply to the DEVELOPMENT Supabase project only after Clerk third-party auth
-- is enabled in Supabase and the Clerk client is deployed to a preview.
-- Existing UUID ownership values are preserved as text; this migration does not
-- delete rows. Existing Supabase Auth users do not automatically map to Clerk IDs.
-- Before production, explicitly map any legacy rows to the corresponding Clerk ID.

begin;

do $$
declare t text; c record;
begin
  -- Existing RLS policies may depend on UUID ownership columns. Remove them
  -- before converting those columns to Clerk string subjects.
  for c in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname='public'
      and tablename = any(array[
        'profiles','subscriptions','payment_history','stash_budgets',
        'stash_notification_preferences','stash_push_subscriptions',
        'stash_bank_connections','stash_bank_transactions','stash_notification_log',
        'stash_verified_savings','stash_activity_log'
      ])
  loop
    execute format('drop policy if exists %I on %I.%I', c.policyname, c.schemaname, c.tablename);
  end loop;

  if to_regclass('public.profiles') is not null then
    -- Policies depending on profiles.id must be removed before changing its type.
    for c in select policyname from pg_policies where schemaname='public' and tablename='profiles' loop
      execute format('drop policy if exists %I on public.profiles', c.policyname);
    end loop;
    alter table public.profiles drop constraint if exists profiles_id_fkey;
    alter table public.profiles alter column id type text using id::text;
  end if;
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions',
    'stash_notification_log','stash_verified_savings','stash_activity_log','profiles'
  ] loop
    if to_regclass('public.'||t) is not null
       and exists (select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name='user_id') then
      for c in
        select con.conname
        from pg_constraint con
        join pg_attribute a on a.attrelid=con.conrelid and a.attnum=any(con.conkey)
        where con.contype='f' and con.conrelid=to_regclass('public.'||t) and a.attname='user_id'
      loop
        execute format('alter table public.%I drop constraint %I',t,c.conname);
      end loop;
      execute format('alter table public.%I alter column user_id type text using user_id::text',t);
    end if;
  end loop;

  if to_regclass('public.stash_activity_log') is not null then
    alter table public.stash_activity_log alter column user_id type text using user_id::text;
    alter table public.stash_activity_log alter column actor_id type text using actor_id::text;
  end if;
end $$;

-- Clerk handles MFA before issuing the authenticated session. Remove the old
-- Supabase Auth MFA dependency and its restrictive policies.
do $$
declare p record; t text;
begin
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions',
    'stash_notification_log','stash_verified_savings','stash_activity_log','profiles'
  ] loop
    if to_regclass('public.'||t) is not null then
      for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
        execute format('drop policy if exists %I on public.%I',p.policyname,t);
      end loop;
    end if;
  end loop;
end $$;

drop function if exists public.stash_two_step_ok();

-- Profile rows are keyed by the Clerk subject after the UUID-to-text conversion above.
do $$
begin
  if to_regclass('public.profiles') is not null then
    alter table public.profiles enable row level security;
    create policy "Clerk users manage own profile" on public.profiles
      for all to authenticated
      using (id = (select auth.jwt()->>'sub'))
      with check (id = (select auth.jwt()->>'sub'));
  end if;
end $$;

-- All user-owned tables use the Clerk JWT subject (a string such as user_...).
do $$
declare t text;
begin
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets',
    'stash_notification_preferences','stash_push_subscriptions','stash_verified_savings'
  ] loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I enable row level security',t);
      execute format(
        'create policy "Clerk users manage own rows" on public.%I for all to authenticated using (user_id = (select auth.jwt()->>''sub'')) with check (user_id = (select auth.jwt()->>''sub''))',
        t
      );
    end if;
  end loop;
end $$;

-- Sensitive/provider-fed records are read-only to app clients.
do $$
declare t text;
begin
  foreach t in array array['stash_bank_connections','stash_bank_transactions','stash_notification_log'] loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I enable row level security',t);
      execute format(
        'create policy "Clerk users read own rows" on public.%I for select to authenticated using (user_id = (select auth.jwt()->>''sub''))',
        t
      );
    end if;
  end loop;
end $$;

-- A payment/saving row may only reference a subscription owned by the same user.
do $$
declare t text;
begin
  foreach t in array array['payment_history','stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format(
        'create policy "Linked subscription must be own (insert)" on public.%I as restrictive for insert to authenticated with check (%1$I.subscription_id is null or exists (select 1 from public.subscriptions s where s.id = %1$I.subscription_id and s.user_id = (select auth.jwt()->>''sub'')))',
        t
      );
      execute format(
        'create policy "Linked subscription must be own (update)" on public.%I as restrictive for update to authenticated using (true) with check (%1$I.subscription_id is null or exists (select 1 from public.subscriptions s where s.id = %1$I.subscription_id and s.user_id = (select auth.jwt()->>''sub'')))',
        t
      );
    end if;
  end loop;
end $$;

-- Activity log is private and cannot be written directly by the client.
do $$ begin
  if to_regclass('public.stash_activity_log') is not null then
    alter table public.stash_activity_log enable row level security;
    revoke all on public.stash_activity_log from anon, authenticated;
    grant select on public.stash_activity_log to authenticated;
    create policy "Clerk users view own activity" on public.stash_activity_log
      for select to authenticated using (user_id = (select auth.jwt()->>'sub'));
  end if;
end $$;

create or replace function public.stash_log_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare row_data jsonb; subject text; actor text;
begin
  if tg_op = 'DELETE' then row_data := to_jsonb(old); else row_data := to_jsonb(new); end if;
  subject := row_data ->> 'user_id';
  actor := coalesce(auth.jwt()->>'sub', subject);
  if subject is not null then
    insert into public.stash_activity_log (user_id, actor_id, table_name, action, record_id)
    values (subject, actor, tg_table_name, tg_op, row_data ->> 'id');
  end if;
  return null;
end $$;
revoke all on function public.stash_log_activity() from public, anon, authenticated;

-- A service-role-only lookup allows the post-login migration function to
-- match a verified Clerk email to its legacy Supabase Auth UUID. It exposes no
-- auth.users data to normal app clients.
create or replace function public.stash_legacy_user_id(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from auth.users u
  where lower(u.email) = lower(p_email)
  limit 1
$$;
revoke all on function public.stash_legacy_user_id(text) from public, anon, authenticated;
grant execute on function public.stash_legacy_user_id(text) to service_role;

-- Profile storage uses Clerk user IDs as the first folder segment.
drop policy if exists "Users can upload their own profile picture" on storage.objects;
drop policy if exists "Users can update their own profile picture" on storage.objects;
drop policy if exists "Users can delete their own profile picture" on storage.objects;
create policy "Clerk users upload own profile picture" on storage.objects
  for insert to authenticated
  with check (bucket_id='profile-pictures' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
create policy "Clerk users update own profile picture" on storage.objects
  for update to authenticated
  using (bucket_id='profile-pictures' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'))
  with check (bucket_id='profile-pictures' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
create policy "Clerk users delete own profile picture" on storage.objects
  for delete to authenticated
  using (bucket_id='profile-pictures' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));

commit;
