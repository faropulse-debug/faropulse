#!/usr/bin/env bash
# RB-6 · Lo que no va en este repo, que es público: la lista de diferencias conocidas y el detalle
# de las nuevas. Viven en el repo privado. En el log no se imprime nada de eso.
#   privado.sh traer <archivo de control/> <destino>      privado.sh guardar <informe>
set -euo pipefail
: "${RESPALDO_LLAVE:?}"
REPO=git@github.com:faropulse-debug/faropulse-respaldos.git
umask 077
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
printf '%s\n' "$RESPALDO_LLAVE" > "$T/llave"
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$T/conocidos"
export GIT_SSH_COMMAND="ssh -i $T/llave -o IdentitiesOnly=yes -o UserKnownHostsFile=$T/conocidos"

case "${1:-}" in
  traer)
    git clone -q --depth 1 --branch main "$REPO" "$T/repo" 2>/dev/null || { echo "::error::No se pudo leer el repo privado"; exit 1; }
    cp "$T/repo/control/$2" "$3" 2>/dev/null || { echo "::error::Falta la lista de diferencias conocidas"; exit 1; } ;;
  guardar)
    RAMA="control/$(date -u +%Y-%m-%dT%H%M%SZ)"
    git init -q "$T/repo"; cp "$2" "$T/repo/informe.txt"; cd "$T/repo"
    git add informe.txt
    git -c user.name=faro-control -c user.email=control@faropulse.invalid commit -qm "$RAMA"
    git push -q "$REPO" "HEAD:refs/heads/$RAMA" 2>/dev/null || { echo "::error::No se pudo guardar el detalle"; exit 1; }
    echo "Detalle guardado: $RAMA" ;;
  *) echo "Uso: privado.sh traer|guardar"; exit 2 ;;
esac
