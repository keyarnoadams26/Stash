-- Read-only check. Paste into the Supabase SQL Editor.

-- A. Every table should show rls_on = true.
select c.relname as table_name, c.relrowsecurity as rls_on,
       (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname) as policies
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r' order by rls_on, table_name;

-- B. Read every policy. Be suspicious of any "true" condition on a table holding user data.
select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname='public' order by tablename, policyname;

-- C. Accounts that have signed up. Delete test or unknown ones in Authentication > Users.
select email, created_at, last_sign_in_at, email_confirmed_at is not null as confirmed
from auth.users order by created_at;
