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
lista=$(mktemp); sql=$(mktemp)
trap 'rm -f "$lista" "$sql"' EXIT
pg_restore -l copia.dump | grep -v '^;' |
  grep -vE ' (SCHEMA - public|COMMENT - SCHEMA public|ACL - SCHEMA public|DEFAULT ACL .* supabase_admin) ?' |
  awk '!/ auth / || / (TRIGGER|TABLE DATA|SEQUENCE SET) auth /' |
  grep -v ' TABLE DATA auth schema_migrations ' > "$lista"

{
  # Mientras se cargan los datos no corren triggers: las filas entran como estaban.
  echo "SET session_replication_role = replica;"
  # Un proyecto nuevo les da permisos por defecto a anon y authenticated sobre todo lo que se
  # crea. La copia trae los permisos justos y, al final, sus propios valores por defecto.
  cat <<'SQL'
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT DISTINCT d.defaclobjtype AS tipo, a.grantee FROM pg_default_acl d, aclexplode(d.defaclacl) a
    WHERE d.defaclnamespace = 'public'::regnamespace AND d.defaclrole = current_user::regrole AND a.grantee <> d.defaclrole
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON %s FROM %s',
      CASE r.tipo WHEN 'r' THEN 'TABLES' WHEN 'S' THEN 'SEQUENCES' WHEN 'f' THEN 'FUNCTIONS' WHEN 'T' THEN 'TYPES' END,
      CASE r.grantee WHEN 0 THEN 'PUBLIC' ELSE r.grantee::regrole::text END);
  END LOOP;
END $$;
SQL
  pg_restore --no-owner --use-list="$lista" -f - copia.dump
  echo "SET session_replication_role = origin;"
  cat despues.sql
} > "$sql"
# Recién con el SQL entero escrito se toca la base: si algo de arriba falla, no llega acá.
psql -qX --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$sql"
echo "Recuperado."
