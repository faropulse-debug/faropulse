#!/usr/bin/env bash
# RB-7 · Deja en la rama produccion un commit nuevo con el contenido exacto de GITHUB_SHA y se para
# en él. Siempre es un commit nuevo: así cada publicación dispara un despliegue, también al
# reintentar. DESTINO y PUBLICAR_LLAVE: a dónde y con qué llave (en las pruebas, un repo local).
set -euo pipefail
DESTINO="${DESTINO:-git@github.com:faropulse-debug/faropulse.git}"
if [ -n "${PUBLICAR_LLAVE:-}" ]; then
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; chmod 700 "$T"
  (umask 077; printf '%s\n' "$PUBLICAR_LLAVE" > "$T/llave")
  echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$T/conocidos"
  export GIT_SSH_COMMAND="ssh -i $T/llave -o IdentitiesOnly=yes -o UserKnownHostsFile=$T/conocidos"
fi
git fetch -q "$DESTINO" refs/heads/produccion || { echo "::error::Falta la rama produccion"; exit 1; }
ACTUAL=$(git rev-parse FETCH_HEAD)
# Lo publicado antes es el segundo padre; en el commit con el que se creó la rama, él mismo.
PUBLICADO=$(git rev-parse -q --verify "$ACTUAL^2" || echo "$ACTUAL")
[ "$(git rev-parse "$ACTUAL^{tree}")" = "$(git rev-parse "$PUBLICADO^{tree}")" ] || PUBLICADO=$ACTUAL
# Repetir una corrida vieja traería de vuelta código anterior.
git merge-base --is-ancestor "$PUBLICADO" "$GITHUB_SHA" || { echo "::error::Lo publicado es más nuevo que este commit"; exit 1; }
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_AUTHOR_NAME=$(git log -1 --format=%an "$GITHUB_SHA"); GIT_AUTHOR_EMAIL=$(git log -1 --format=%ae "$GITHUB_SHA")
GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME; GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
NUEVO=$(git commit-tree "$GITHUB_SHA^{tree}" -p "$ACTUAL" -p "$GITHUB_SHA" -m "Publicar ${GITHUB_SHA:0:7}")
# Sin --force: si alguien movió la rama mientras tanto, falla.
git push -q "$DESTINO" "$NUEVO:refs/heads/produccion"
git checkout -q --detach "$NUEVO"
echo "produccion: ${GITHUB_SHA:0:7}"
