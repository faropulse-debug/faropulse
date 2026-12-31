#!/usr/bin/env bash
# Lee ramas <destino>/<AAAA-MM-DDTHHMMSSZ> y escribe las que se pueden borrar. Quedan: las de
# los últimos 14 días, la primera de cada mes de los últimos 12, y siempre las 14 más nuevas.
set -euo pipefail
hoy=${HOY:-$(date -u +%F)}
dias=$(date -u -d "$hoy - 14 days" +%F); meses=$(date -u -d "${hoy:0:7}-01 - 11 months" +%Y-%m)
sort | { grep -E '^[a-z-]+/[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z$' || true; } | awk -v dias="$dias" -v meses="$meses" '
  { rama[NR] = $0; sub(/^[^\/]*\//, ""); fecha[NR] = substr($0, 1, 10); mes[NR] = substr($0, 1, 7) }
  END { for (i = 1; i <= NR; i++) {
    primera = !(mes[i] in visto); visto[mes[i]] = 1
    if (i > NR - 14 || fecha[i] >= dias || (primera && mes[i] >= meses)) continue
    print rama[i] } }'
