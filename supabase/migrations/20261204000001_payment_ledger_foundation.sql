-- Stash payment ledger foundation.
-- Provider-confirmed rows are written by trusted server functions only.
-- Client users may read only their own rows.

create table if not exists public.stash_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  transaction_type text not null check (transaction_type in ('stash_plan','external_subscription','bank_import','refund')),
  source text not null check (source in ('peach','banklink','manual','affiliate')),
  provider_reference text,
  merchant_name text not null,
  gross_amount numeric(14,2) not null check (gross_amount >= 0),
  transaction_fee numeric(14,2) not null default 0 check (transaction_fee >= 0),
  net_amount numeric(14,2) not null,
  currency text not null default 'ZAR' check (char_length(currency) = 3),
  status text not null default 'pending' check (status in ('pending','succeeded','failed','refunded','cancelled')),
  payment_method text,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists stash_payment_transactions_user_date_idx
  on public.stash_payment_transactions(user_id, occurred_at desc);
create index if not exists stash_payment_transactions_status_idx
  on public.stash_payment_transactions(status, occurred_at desc);
create unique index if not exists stash_payment_transactions_provider_ref_uidx
  on public.stash_payment_transactions(source, provider_reference)
  where provider_reference is not null;

alter table public.stash_payment_transactions enable row level security;
drop policy if exists "Users read own payment transactions" on public.stash_payment_transactions;
create policy "Users read own payment transactions"
  on public.stash_payment_transactions
  for select to authenticated
  using (user_id = (select auth.uid())::text);

revoke insert, update, delete on public.stash_payment_transactions from anon, authenticated;
grant select on public.stash_payment_transactions to authenticated;
