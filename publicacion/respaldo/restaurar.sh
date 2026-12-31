#!/usr/bin/env bash
# Recupera un respaldo en un proyecto de Supabase vacío. La conexión va en PGHOST, PGUSER y
# compañía (ver COMO-RESTAURAR.md). Es una sola transacción: entra todo o no cambia nada.
#   restaurar.sh <carpeta con copia.dump y despues.sql>
set -euo pipefail
cd "$1"
[ "$(psql -qXAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" = 0 ] ||
  { echo "El destino ya tiene tablas: este script solo carga en un proyecto vacío." >&2; exit 1; }

# Un proyecto nuevo ya trae el esquema public y las tablas de auth. De auth van los datos y
# los triggers, que son nuestros: Supabase no pone ninguno ahí.
lista=$(mktemp)
pg_restore -l copia.dump | grep -v '^;' |
  grep -vE ' (SCHEMA - public|COMMENT - SCHEMA public|ACL - SCHEMA public|DEFAULT ACL .* supabase_admin) ?' |
  awk '{ esquema = $4 == "TABLE" && $5 == "DATA" ? $6 : ($4 == "SEQUENCE" && $5 == "SET" ? $6 : $5) }
       $5 == "-" { if ($6 != "auth" && $7 != "auth") print; next }
       esquema != "auth" { print; next }
       $4 == "TRIGGER" { print; next }
       ($5 == "DATA" || $5 == "SET") && $7 != "schema_migrations" { print }' > "$lista"

{
  # Mientras se cargan los datos no corren triggers: las filas entran como estaban.
  echo "SET session_replication_role = replica;"
  pg_restore --no-owner --use-list="$lista" -f - copia.dump
  echo "SET session_replication_role = origin;"
  cat despues.sql
} | psql -qX --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY="${DETALLE:-sqlstate}"
rm "$lista"
echo "Recuperado."
