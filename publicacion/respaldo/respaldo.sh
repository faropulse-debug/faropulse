#!/usr/bin/env bash
# RB-4 · Respaldo cifrado de la base, con una restauración de prueba en cada corrida.
#   1. Copia public, auth y supabase_migrations, y saca una huella de cada tabla.
#   2. Cifra el archivo y borra la copia sin cifrar.
#   3. Descifra el archivo cifrado, lo restaura en una base vacía y compara las huellas.
#   4. Solo si coinciden, lo guarda en el repo privado y borra los que ya no hacen falta.
# El repo es público y sus logs también: acá no se imprimen datos, cantidades ni claves.
set -euo pipefail
: "${DESTINO:?}" "${RESPALDO_DB_HOST:?}" "${RESPALDO_DB_USUARIO:?}" "${RESPALDO_DB_CLAVE:?}" "${RESPALDO_CIFRADO:?}" "${RESPALDO_LLAVE:?}"
REPO_RESPALDOS=git@github.com:faropulse-debug/faropulse-respaldos.git
# Fija por contenido: con ella pasan los datos sin cifrar.
IMAGEN=postgres:17@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57
AQUI=$(cd "$(dirname "$0")" && pwd)

umask 077
T=$(mktemp -d); mkdir "$T/datos"; chmod 777 "$T/datos"
trap 'docker rm -f faro-restauracion >/dev/null 2>&1 || true; sudo rm -rf "$T"' EXIT
paso() { echo "── $*"; }

docker run -d --name faro-restauracion -e POSTGRES_HOST_AUTH_METHOD=trust -v "$T/datos:/datos" -v "$AQUI:/respaldo:ro" "$IMAGEN" >/dev/null
en_origen() { docker exec -e PGPASSWORD="$RESPALDO_DB_CLAVE" -e PGSSLMODE=require -e PGHOST="$RESPALDO_DB_HOST" -e PGPORT=5432 -e PGUSER="$RESPALDO_DB_USUARIO" -e PGDATABASE=postgres faro-restauracion "$@"; }
en_prueba() { docker exec faro-restauracion "$@"; }

paso "Copiar"
en_origen psql -qX -v ON_ERROR_STOP=1 -f /respaldo/copiar.sql >/dev/null 2>"$T/error" || { echo "::error::No se pudo copiar la base"; grep -oE 'ERROR:  [a-z ]+' "$T/error" | head -3; exit 1; }
en_prueba test -s /datos/copia.dump
en_prueba test -s /datos/origen.txt

paso "Cifrar"
sudo chown -R "$(id -u)" "$T/datos"
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 -o "$T/copia.gpg" "$T/datos/copia.dump" 3<<<"$RESPALDO_CIFRADO"
rm "$T/datos/copia.dump"

paso "Descifrar y restaurar en una base vacía"
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt -o "$T/datos/copia.dump" "$T/copia.gpg" 3<<<"$RESPALDO_CIFRADO"
chmod 644 "$T/datos/copia.dump" "$T/datos/origen.txt"
for _ in $(seq 30); do en_prueba pg_isready -qh 127.0.0.1 -U postgres && break; sleep 1; done
{ en_prueba psql -qX -U postgres -v ON_ERROR_STOP=1 -f /respaldo/preparar-prueba.sql &&
  en_prueba pg_restore -U postgres -d postgres --no-owner --no-acl --exit-on-error /datos/copia.dump &&
  en_prueba psql -qX -U postgres -v ON_ERROR_STOP=1 -f /respaldo/huella-prueba.sql; } >/dev/null 2>"$T/error" ||
  { echo "::error::La copia no se pudo restaurar"; grep -oE 'error: .{0,160}' "$T/error" | head -3; exit 1; }
en_prueba cmp -s /datos/origen.txt /datos/restaurada.txt || { echo "::error::Lo restaurado no es igual al original"; exit 1; }
echo "Todas las tablas restauradas son iguales al original."

paso "Guardar"
mkdir -m 700 "$T/ssh"; printf '%s\n' "$RESPALDO_LLAVE" > "$T/ssh/llave"
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$T/ssh/conocidos"
export GIT_SSH_COMMAND="ssh -i $T/ssh/llave -o IdentitiesOnly=yes -o UserKnownHostsFile=$T/ssh/conocidos"
RAMA="$DESTINO/$(date -u +%Y-%m-%dT%H%M%SZ)"
git init -q "$T/repo"; cd "$T/repo"
split -b 90M -d "$T/copia.gpg" copia.gpg.
sha256sum copia.gpg.* > SHA256SUMS
cp "$AQUI/COMO-RESTAURAR.md" .
git add -A
git -c user.name=faro-respaldo -c user.email=respaldo@faropulse.invalid commit -qm "$RAMA"
git push -q "$REPO_RESPALDOS" "HEAD:refs/heads/$RAMA"
[ "$(git ls-remote "$REPO_RESPALDOS" "refs/heads/$RAMA" | cut -f1)" = "$(git rev-parse HEAD)" ]
echo "Guardado: $RAMA"

paso "Borrar los que ya no hacen falta"
git ls-remote "$REPO_RESPALDOS" "refs/heads/$DESTINO/*" | cut -f2 | sed 's|refs/heads/||' > "$T/todos"
bash "$AQUI/vencidos.sh" < "$T/todos" | while read -r vieja; do git push -q "$REPO_RESPALDOS" --delete "$vieja"; echo "Borrado: $vieja"; done
echo "rama=$RAMA" >> "${GITHUB_OUTPUT:-/dev/null}"
