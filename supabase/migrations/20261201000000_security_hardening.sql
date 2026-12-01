-- STASH security hardening. Safe to re-run.
-- Run this in the Supabase SQL Editor (or `supabase db push`) after the earlier migrations.

-- 1. Row security stays on for every table that holds user data.
do $$
declare t text;
begin
  foreach t in array array['subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions','stash_notification_log',
    'stash_price_comparisons','stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- 2. Two-step login: once an account has a verified authenticator, a password alone
--    (an "aal1" session) can no longer read or change that account's data.
create or replace function public.stash_two_step_ok()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function public.stash_two_step_ok() from public, anon;
grant execute on function public.stash_two_step_ok() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_push_subscriptions','stash_bank_connections','stash_bank_transactions','stash_notification_log',
    'stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists "Require two-step login when enabled" on public.%I', t);
      execute format('create policy "Require two-step login when enabled" on public.%I as restrictive for all to authenticated using ((select public.stash_two_step_ok())) with check ((select public.stash_two_step_ok()))', t);
    end if;
  end loop;
end $$;

-- 3. A record may only point at a subscription that belongs to the same user.
do $$
declare t text;
begin
  foreach t in array array['payment_history','stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists "Linked subscription must be own (insert)" on public.%I', t);
      execute format('drop policy if exists "Linked subscription must be own (update)" on public.%I', t);
      execute format('create policy "Linked subscription must be own (insert)" on public.%1$I as restrictive for insert to authenticated with check (%1$I.subscription_id is null or exists (select 1 from public.subscriptions s where s.id = %1$I.subscription_id and s.user_id = (select auth.uid())))', t);
      execute format('create policy "Linked subscription must be own (update)" on public.%1$I as restrictive for update to authenticated using (true) with check (%1$I.subscription_id is null or exists (select 1 from public.subscriptions s where s.id = %1$I.subscription_id and s.user_id = (select auth.uid())))', t);
    end if;
  end loop;
end $$;

-- 4. Limits on what people can type, enforced by the database and not only the app.
--    "not valid" leaves existing rows alone and checks every new or edited row.
do $$
declare r record;
begin
  for r in select * from (values
    ('subscriptions','name','stash_name_length','char_length(btrim(name)) between 1 and 100'),
    ('subscriptions','category','stash_category_length','char_length(category) <= 40'),
    ('subscriptions','currency','stash_currency_code','currency ~ ''^[A-Z]{3}$'''),
    ('subscriptions','notes','stash_notes_length','char_length(notes) <= 1000'),
    ('payment_history','name','stash_name_length','char_length(name) <= 100'),
    ('payment_history','currency','stash_currency_code','currency ~ ''^[A-Z]{3}$'''),
    ('stash_budgets','category','stash_category_length','char_length(category) <= 40'),
    ('stash_budgets','currency','stash_currency_code','currency ~ ''^[A-Z]{3}$'''),
    ('stash_verified_savings','provider','stash_provider_length','char_length(provider) between 1 and 100'),
    ('stash_verified_savings','currency','stash_currency_code','currency ~ ''^[A-Z]{3}$'''),
    ('stash_verified_savings','evidence_note','stash_note_length','char_length(evidence_note) <= 300'),
    ('stash_price_comparisons','source_url','stash_source_https','source_url ~ ''^https://''')
  ) as v(tbl, col, suffix, expr) loop
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name=r.tbl and column_name=r.col)
       and not exists (select 1 from pg_constraint where conrelid = to_regclass('public.'||r.tbl) and conname = r.tbl||'_'||r.suffix) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', r.tbl, r.tbl||'_'||r.suffix, r.expr);
    end if;
  end loop;
end $$;

-- 5. Activity log: what changed and when (no names, prices or notes).
--    People can read their own entries. Nobody can write or edit them from the app.
create table if not exists public.stash_activity_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid,
  table_name text not null,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  record_id text,
  happened_at timestamptz not null default now()
);
alter table public.stash_activity_log enable row level security;
revoke all on public.stash_activity_log from anon, authenticated;
grant select on public.stash_activity_log to authenticated;
drop policy if exists "Users view own activity" on public.stash_activity_log;
create policy "Users view own activity" on public.stash_activity_log
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Require two-step login when enabled" on public.stash_activity_log;
create policy "Require two-step login when enabled" on public.stash_activity_log
  as restrictive for all to authenticated using ((select public.stash_two_step_ok()));
create index if not exists stash_activity_log_user_time_idx on public.stash_activity_log(user_id, happened_at desc);

create or replace function public.stash_log_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare row_data jsonb;
begin
  if tg_op = 'DELETE' then row_data := to_jsonb(old); else row_data := to_jsonb(new); end if;
  -- Skipped while an account is being deleted, because the user no longer exists.
  insert into public.stash_activity_log (user_id, actor_id, table_name, action, record_id)
  select u.id, auth.uid(), tg_table_name, tg_op, row_data ->> 'id'
  from auth.users u where u.id = (row_data ->> 'user_id')::uuid;
  return null;
end $$;
revoke all on function public.stash_log_activity() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['subscriptions','payment_history','stash_budgets','stash_notification_preferences',
    'stash_bank_connections','stash_verified_savings'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop trigger if exists stash_activity on public.%I', t);
      execute format('create trigger stash_activity after insert or update or delete on public.%I for each row execute function public.stash_log_activity()', t);
    end if;
  end loop;
end $$;
