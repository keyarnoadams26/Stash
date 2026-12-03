-- Test-only checkout sessions. These records never grant paid entitlements.
create table if not exists public.stash_billing_sandbox_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  plan text not null check (plan in ('plus','premium')),
  amount_zar numeric(12,2) not null check (amount_zar > 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  status text not null default 'created' check (status in ('created','completed','expired')),
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists stash_billing_sandbox_sessions_user_idx
  on public.stash_billing_sandbox_sessions (user_id, created_at desc);
alter table public.stash_billing_sandbox_sessions enable row level security;
-- No client policies: only the Edge Function service role may create/update sessions.
comment on table public.stash_billing_sandbox_sessions is
  'Non-production mock checkout sessions. Completing these never grants paid access.';
