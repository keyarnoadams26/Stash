#!/usr/bin/env bash
# Saves a copy of the STASH database to backups/. Needs the Supabase CLI and Docker.
# Usage: SUPABASE_DB_URL='postgresql://...' ./scripts/backup.sh
# The files contain personal data: store them privately and never commit them.
set -euo pipefail
: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL to the connection string from the Supabase dashboard}"
cd "$(dirname "$0")/.."
umask 077
out="backups/$(date +%Y-%m-%d-%H%M)"
mkdir -p "$out"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$out/roles.sql" --role-only
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$out/schema.sql"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$out/data.sql" --data-only --use-copy
echo "Backup saved in $out"
