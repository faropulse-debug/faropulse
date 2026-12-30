#!/usr/bin/env bash
# Verifica que los agentes puedan trabajar: herramientas con sesión, clones limpios
# y al día, identidad de git y archivos de entorno. Correr al empezar cada tanda:
#
#   bash scripts/check-agentes.sh
#
# Solo lectura: no hace fetch, no cambia ramas ni archivos. De los archivos de
# entorno mira solo que existan y no estén vacíos: nunca imprime su contenido.
# Sale con 1 si falta algo, y dice cómo se arregla.
set -u
export GIT_OPTIONAL_LOCKS=0  # sin esto, git status puede reescribir el índice

FAILURES=0
ok()   { echo "  ✅ $1"; }
fail() { echo "  ❌ $1"; echo "     Arreglo: $2"; FAILURES=$((FAILURES + 1)); }

echo "Herramientas"

# codex: el de WSL. Un binario de Windows (/mnt/...) no ve los clones como se espera.
CODEX="$HOME/.npm-global/bin/codex"
[ -x "$CODEX" ] || CODEX=$(type -P codex || true)
case "$CODEX" in
  '')     fail "codex no está instalado" "npm install -g @openai/codex, dentro de WSL" ;;
  /mnt/*) fail "codex es el binario de Windows ($CODEX)" "npm install -g @openai/codex, dentro de WSL" ;;
  *) if "$CODEX" login status >/dev/null 2>&1 </dev/null; then ok "codex instalado y con sesión"
     else fail "codex no tiene sesión" "$CODEX login"; fi ;;
esac

if ! type -P gh >/dev/null; then fail "gh no está instalado" "sudo apt install gh"
elif gh auth status >/dev/null 2>&1 </dev/null; then ok "gh instalado y con sesión"
else fail "gh no tiene sesión" "gh auth login"; fi

# check_clone <carpeta> <rol> <archivos de entorno...>
check_clone() {
  local name=$1 role=$2 dir="$HOME/$1" remote changes unpushed file
  shift 2
  echo "~/$name ($role)"
  if ! git -C "$dir" rev-parse --git-dir >/dev/null 2>&1; then
    fail "no existe o no es un repo" "git clone https://github.com/faropulse-debug/faropulse.git ~/$name"
    return
  fi

  if ! changes=$(git -C "$dir" status --porcelain 2>/dev/null); then
    fail "git status falla" "correr git -C ~/$name status y resolver el error que muestra"
  elif [ -z "$changes" ]; then ok "limpio"
  else fail "$(wc -l <<<"$changes") archivo(s) sin commitear" "git -C ~/$name status, y commitear y pushear lo que sirva"; fi

  if ! unpushed=$(git -C "$dir" log -1 --format=%h HEAD --not --remotes 2>/dev/null); then
    fail "git log falla" "correr git -C ~/$name log y resolver el error que muestra"
  elif [ -z "$unpushed" ]; then ok "todo pusheado"
  else fail "hay commits sin pushear" "git -C ~/$name log --oneline HEAD --not --remotes, y pushear su rama"; fi

  # Al día = parado sobre algo que ya incluye la punta actual de develop.
  remote=$(GIT_TERMINAL_PROMPT=0 git -C "$dir" ls-remote origin refs/heads/develop 2>/dev/null | cut -f1)
  if [ -z "$remote" ]; then
    fail "no se pudo consultar origin" "revisar la conexión y gh auth status"
  elif git -C "$dir" merge-base --is-ancestor "$remote" HEAD 2>/dev/null; then
    ok "al día con develop (${remote:0:7})"
  else
    fail "no incluye la punta de develop (${remote:0:7})" \
      "con el clon limpio y pusheado: git -C ~/$name fetch --all --prune && git -C ~/$name switch --detach origin/develop"
  fi

  if [ -n "$(git -C "$dir" config user.name)" ] && [ -n "$(git -C "$dir" config user.email)" ]; then ok "identidad de git"
  else fail "sin identidad de git" "git -C ~/$name config user.name '<nombre>' && git -C ~/$name config user.email '<email>'"; fi

  for file in "$@"; do
    if [ -f "$dir/$file" ] && [ -s "$dir/$file" ]; then ok "$file"
    else fail "falta $file o está vacío" "pedírselo a Tano: no se copia entre clones sin su OK"; fi
  done
}

# .env.staging (acceso de administración a STG) solo lo necesita quien aplica migraciones.
check_clone faro-cc    "Claude Code" .env.local .env.stg-test-users .env.staging
check_clone faro-codex "Codex UI"    .env.local .env.stg-test-users
check_clone faro-ag    "Codex QA"    .env.local .env.stg-test-users

echo
if [ "$FAILURES" -gt 0 ]; then
  echo "❌ $FAILURES problema(s). Resolvelos antes de empezar la tanda."
  exit 1
fi
echo "✅ Todo listo."
