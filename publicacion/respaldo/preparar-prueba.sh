#!/usr/bin/env bash
# Deja la base de prueba como un proyecto nuevo: auth con sus tablas vacías, sin nada nuestro.
# En un proyecto real las crea el servicio de usuarios de Supabase, que acá no corre.
set -euo pipefail
psql -qX -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c 'DROP SCHEMA auth CASCADE' -c 'GRANT CREATE ON DATABASE postgres TO supabase_auth_admin'
pg_restore -l /datos/copia.dump | grep -E ' auth( |$)' | grep -vE '; [0-9]+ [0-9]+ (TRIGGER|TABLE DATA|SEQUENCE SET) ' > /tmp/auth.lista
pg_restore -l /datos/copia.dump | grep -E ' TABLE DATA auth schema_migrations ' >> /tmp/auth.lista
pg_restore --use-list=/tmp/auth.lista -f - /datos/copia.dump | psql -qX --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate
