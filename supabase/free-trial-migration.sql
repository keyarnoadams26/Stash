-- Stash free-trial tracking migration
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS is_trial boolean NOT NULL DEFAULT false;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS trial_end_date date;

-- Set trial_end_date for trial subscriptions; payment_date remains the expected billing date.
