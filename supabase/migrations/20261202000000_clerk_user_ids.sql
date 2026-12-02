-- STASH: prepare Supabase data ownership for Clerk user IDs.
-- IMPORTANT: Do not run this migration until the Clerk client migration is deployed
-- to a test environment and the Clerk JWT is enabled as a Supabase third-party auth provider.
-- Existing UUID user IDs are retained as text; no rows are deleted. Existing Supabase Auth
-- UUID identities do not automatically map to Clerk IDs, so any existing user-owned data
-- needs an explicit identity mapping before production cutover.

begin;

-- Drop foreign keys to auth.users and convert ownership identifiers to text.
do $$
declare
  t text;
  c record;
begin
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions',
    'stash_notification_log','stash_verified_savings','stash_activity_log'
  ] loop
    if to_regclass('public.'||t) is not null
       and exists (select 1 from information_schema.columns
                   where table_schema='public' and table_name=t and column_name='user_id') then
      for c in
        select con.conname
        from pg_constraint con
        join pg_attribute a on a.attrelid=con.conrelid and a.attnum=any(con.conkey)
        where con.contype='f' and con.conrelid=to_regclass('public.'||t)
          and a.attname='user_id'
      loop
        execute format('alter table public.%I drop constraint %I',t,c.conname);
      end loop;
      execute format('alter table public.%I alter column user_id type text using user_id::text',t);
    end if;
  end loop;

  if to_regclass('public.stash_activity_log') is not null then
    alter table public.stash_activity_log alter column actor_id type text using actor_id::text;
  end if;
end $$;

-- Clerk JWT subject is a string (for example, user_...). Never cast it to UUID.
-- Replace existing user ownership policies with subject-based policies.
do $$
declare t text;
begin
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions',
    'stash_notification_log','stash_verified_savings'
  ] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists "Users manage their own subscriptions" on public.%I',t);
      execute format('drop policy if exists "Users manage own payment history" on public.%I',t);
      execute format('drop policy if exists "Users manage own budgets" on public.%I',t);
      execute format('drop policy if exists "Users manage own notification preferences" on public.%I',t);
      execute format('drop policy if exists "Users manage own push subscriptions" on public.%I',t);
      execute format('drop policy if exists "Users view own bank connections" on public.%I',t);
      execute format('drop policy if exists "Users view own bank transactions" on public.%I',t);
      execute format('drop policy if exists "Users view own notification log" on public.%I',t);
      execute format('drop policy if exists "Users manage their own verified savings" on public.%I',t);
      execute format('drop policy if exists "Require two-step login when enabled" on public.%I',t);
      execute format('drop policy if exists "Linked subscription must be own (insert)" on public.%I',t);
      execute format('drop policy if exists "Linked subscription must be own (update)" on public.%I',t);
    end if;
  end loop;
end $$;

-- Client-managed tables: users can only access rows whose user_id matches Clerk's JWT sub.
do $$
declare t text;
begin
  foreach t in array array[
    'subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_verified_savings'
  ] loop
    if to_regclass('public.'||t) is not null then
      execute format(
        'create policy "Clerk users manage own rows" on public.%I for all to authenticated using (user_id = (select auth.jwt()->>''sub'')) with check (user_id = (select auth.jwt()->>''sub''))',
        t
      );
    end if;
  end loop;
end $$;

-- Bank records and notification logs remain read-only from the client.
do $$
declare t text;
begin
  foreach t in array array['stash_bank_connections','stash_bank_transactions','stash_notification_log'] loop
    if to_regclass('public.'||t) is not null then
      execute format(
        'create policy "Clerk users read own rows" on public.%I for select to authenticated using (user_id = (select auth.jwt()->>''sub''))',
        t
      );
    end if;
  end loop;
end $$;

-- Linked records must belong to the same Clerk user as their parent subscription.
do $$
declare t text;
begin
  foreach t in array array['payment_history','stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format(
        'create policy "Linked subscription must be own (insert)" on public.%I as restrictive for insert to authenticated with check (subscription_id is null or exists (select 1 from public.subscriptions s where s.id = subscription_id and s.user_id = (select auth.jwt()->>''sub'')))',
        t
      );
      execute format(
        'create policy "Linked subscription must be own (update)" on public.%I as restrictive for update to authenticated using (true) with check (subscription_id is null or exists (select 1 from public.subscriptions s where s.id = subscription_id and s.user_id = (select auth.jwt()->>''sub'')))',
        t
      );
    end if;
  end loop;
end $$;

-- Activity log stores Clerk IDs and is readable only by the matching user.
do $ begin
  if to_regclass('public.stash_activity_log') is not null then
    drop policy if exists "Users view own activity" on public.stash_activity_log;
    drop policy if exists "Require two-step login when enabled" on public.stash_activity_log;
    create policy "Clerk users view own activity" on public.stash_activity_log
      for select to authenticated using (user_id = (select auth.jwt()->>'sub'));
  end if;
end $;

-- Rebuild the audit trigger without joining auth.users (Clerk identities do not live there).
create or replace function public.stash_log_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare row_data jsonb; subject text;
begin
  if tg_op = 'DELETE' then row_data := to_jsonb(old); else row_data := to_jsonb(new); end if;
  subject := row_data ->> 'user_id';
  if subject is not null then
    insert into public.stash_activity_log (user_id, actor_id, table_name, action, record_id)
    values (subject, coalesce(auth.jwt()->>'sub', subject), tg_table_name, tg_op, row_data ->> 'id');
  end if;
  return null;
end $$;

-- Storage folder names are Clerk IDs, not UUIDs.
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
