-- Stash billing foundation
-- Additive only: does not alter existing subscription/payment-history records.
-- All writes to billing/entitlement records are server-side (service role/webhook only).

create table if not exists public.stash_user_entitlements (
  user_id text primary key,
  plan text not null default 'free' check (plan in ('free','plus','premium')),
  status text not null default 'active' check (status in ('active','trialing','past_due','cancelled','expired')),
  source text not null default 'manual' check (source in ('manual','payfast','admin')),
  valid_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.stash_plan_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  provider text not null check (provider in ('payfast')),
  provider_subscription_id text,
  provider_payment_id text,
  plan text not null check (plan in ('plus','premium')),
  status text not null default 'pending' check (status in ('pending','trialing','active','past_due','cancelled','expired')),
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);

create index if not exists stash_plan_subscriptions_user_status_idx
  on public.stash_plan_subscriptions (user_id, status);

create table if not exists public.stash_payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('payfast')),
  provider_event_id text not null,
  provider_payment_id text,
  user_id text not null,
  plan text check (plan in ('plus','premium')),
  event_type text not null,
  payment_status text not null,
  amount numeric(12,2) check (amount is null or amount >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  processed_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

create index if not exists stash_payment_events_user_processed_idx
  on public.stash_payment_events (user_id, processed_at desc);

alter table public.stash_user_entitlements enable row level security;
alter table public.stash_plan_subscriptions enable row level security;
alter table public.stash_payment_events enable row level security;

drop policy if exists "Users can read own Stash entitlement" on public.stash_user_entitlements;
create policy "Users can read own Stash entitlement"
  on public.stash_user_entitlements for select
  using (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists "Users can read own Stash plan subscriptions" on public.stash_plan_subscriptions;
create policy "Users can read own Stash plan subscriptions"
  on public.stash_plan_subscriptions for select
  using (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists "Users can read own Stash payment events" on public.stash_payment_events;
create policy "Users can read own Stash payment events"
  on public.stash_payment_events for select
  using (user_id = (select auth.jwt() ->> 'sub'));

comment on table public.stash_user_entitlements is
  'Server-managed Stash feature entitlement. Clients may read only their own row; payment providers/webhooks manage writes.';
comment on table public.stash_plan_subscriptions is
  'Server-managed provider subscription references and lifecycle. Never store card numbers, CVVs, bank passwords, or raw payment credentials here.';
comment on table public.stash_payment_events is
  'Idempotent, minimal payment event ledger. Store provider event identifiers and normalized status only, not raw card/bank data.';
