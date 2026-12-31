#!/usr/bin/env bash
# RB-4 · Respaldo cifrado de la base, con una recuperación de prueba en cada corrida.
#   1. Copia public, auth y supabase_migrations, y saca una huella de los datos y la estructura.
#   2. Cifra el archivo y borra la copia sin cifrar.
#   3. Descifra el archivo cifrado y lo recupera con restaurar.sh, el mismo de una emergencia,
#      en una base vacía de Supabase. Compara las huellas.
#   4. Solo si coinciden, lo guarda en el repo privado y borra los que ya no hacen falta.
# El repo es público y sus logs también: acá no se imprimen datos, cantidades ni claves.
set -euo pipefail
: "${DESTINO:?}" "${RESPALDO_DB_HOST:?}" "${RESPALDO_DB_USUARIO:?}" "${RESPALDO_DB_CLAVE:?}" "${RESPALDO_CIFRADO:?}" "${RESPALDO_LLAVE:?}"
REPO_RESPALDOS=git@github.com:faropulse-debug/faropulse-respaldos.git
AQUI=$(cd "$(dirname "$0")" && pwd)
source "$AQUI/imagen.sh"

umask 077
T=$(mktemp -d); mkdir "$T/datos"; chmod 777 "$T/datos"
trap 'docker rm -f faro-restauracion >/dev/null 2>&1 || true; sudo rm -rf "$T"' EXIT
paso() { echo "── $*"; }
# Del error se muestra el código. El texto puede traer datos, salvo en los de la clase 42
# (permisos y nombres que no existen), los de pg_restore y los de estos mismos scripts.
falla() {
  echo "::error::$1"
  grep -oE '(ERROR|FATAL): +(42[0-9A-Z]{3}: .*|[0-9A-Z]{5}\b)|^pg_restore: (error|warning|hint): .*|^/respaldo/[a-z-]+\.sh: .*|^(grep|cat|mktemp|rm): .*|^El destino ya tiene tablas.*|^psql:.*(invalid command|permission denied).*' "$T/error" | sort -u | head -8 || echo "Sin detalle reconocible: $(wc -l < "$T/error") líneas de error."
  exit 1
}

docker run -d --name faro-restauracion -e POSTGRES_PASSWORD=prueba -v "$T/datos:/datos" -v "$AQUI:/respaldo:ro" -v "$AQUI/../supabase-ca-2021.crt:/supabase-ca.crt:ro" "$IMAGEN" >/dev/null
en_origen() { docker exec -e PGPASSWORD="$RESPALDO_DB_CLAVE" -e PGSSLMODE=verify-full -e PGSSLROOTCERT=/supabase-ca.crt -e PGHOST="$RESPALDO_DB_HOST" -e PGPORT=5432 -e PGUSER="$RESPALDO_DB_USUARIO" -e PGDATABASE=postgres faro-restauracion "$@"; }
en_prueba() { docker exec -e PGPASSWORD=prueba -e PGHOST=127.0.0.1 -e PGDATABASE=postgres -e PGUSER="$1" faro-restauracion "${@:2}"; }

paso "Copiar"
en_origen psql -qX -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f /respaldo/copiar.sql >/dev/null 2>"$T/error" || falla "No se pudo copiar la base"
for f in copia.dump despues.sql origen.txt; do en_prueba postgres test -s "/datos/$f"; done

paso "Cifrar"
sudo chown -R "$(id -u)" "$T/datos"
tar -C "$T/datos" -cf "$T/copia.tar" copia.dump despues.sql
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 -o "$T/copia.gpg" "$T/copia.tar" 3<<<"$RESPALDO_CIFRADO"
rm "$T/copia.tar" "$T/datos/copia.dump" "$T/datos/despues.sql"

paso "Descifrar y recuperar en una base vacía"
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$T/copia.gpg" 3<<<"$RESPALDO_CIFRADO" | tar -C "$T/datos" -x
chmod 644 "$T/datos"/*
# La base arranca, se reinicia y recién ahí queda lista.
for _ in $(seq 60); do en_prueba supabase_admin psql -qXAtc 'SELECT 1' >/dev/null 2>&1 && sleep 2 && en_prueba supabase_admin psql -qXAtc 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done
en_prueba supabase_admin bash /respaldo/preparar-prueba.sh >/dev/null 2>"$T/error" || falla "No se pudo preparar la base de prueba"
en_prueba postgres bash /respaldo/restaurar.sh /datos >/dev/null 2>"$T/error" || falla "La copia no se pudo recuperar"
en_prueba supabase_admin psql -qX -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f /respaldo/huella-prueba.sql >/dev/null 2>"$T/error" || falla "No se pudo comparar"
if ! en_prueba postgres cmp -s /datos/origen.txt /datos/restaurada.txt; then
  echo "::error::Lo recuperado no es igual al original en:"
  # Solo el nombre de la tabla o de la parte: ni cantidades ni huellas.
  { sudo diff "$T/datos/origen.txt" "$T/datos/restaurada.txt" || true; } | sed -nE 's/^[<>] ([^|]+)\|.*/\1/p' | sort -u
  exit 1
fi
echo "Lo recuperado es igual al original: datos, estructura y permisos."

paso "Guardar"
mkdir -m 700 "$T/ssh"; printf '%s\n' "$RESPALDO_LLAVE" > "$T/ssh/llave"
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$T/ssh/conocidos"
export GIT_SSH_COMMAND="ssh -i $T/ssh/llave -o IdentitiesOnly=yes -o UserKnownHostsFile=$T/ssh/conocidos"
RAMA="$DESTINO/$(date -u +%Y-%m-%dT%H%M%SZ)"
git init -q "$T/repo"; cd "$T/repo"
split -b 90M -d "$T/copia.gpg" copia.gpg.
sha256sum copia.gpg.* > SHA256SUMS
cp "$AQUI/COMO-RESTAURAR.md" "$AQUI/restaurar.sh" "$AQUI/imagen.sh" .
git add -A
git -c user.name=faro-respaldo -c user.email=respaldo@faropulse.invalid commit -qm "$RAMA"
git push -q "$REPO_RESPALDOS" "HEAD:refs/heads/$RAMA"
[ "$(git ls-remote "$REPO_RESPALDOS" "refs/heads/$RAMA" | cut -f1)" = "$(git rev-parse HEAD)" ]
echo "Guardado: $RAMA"

paso "Borrar los que ya no hacen falta"
git ls-remote "$REPO_RESPALDOS" "refs/heads/$DESTINO/*" | cut -f2 | sed 's|refs/heads/||' > "$T/todos"
bash "$AQUI/vencidos.sh" < "$T/todos" | while read -r vieja; do git push -q "$REPO_RESPALDOS" --delete "$vieja"; echo "Borrado: $vieja"; done
echo "rama=$RAMA" >> "${GITHUB_OUTPUT:-/dev/null}"
