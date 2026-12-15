#!/usr/bin/env bash
# Prueba los tres endpoints con curl.
#
#   ./scripts/probar.sh                         # usa la frase de ejemplo
#   ./scripts/probar.sh "3 lucas en el metro"   # con tu propia frase
#
# Lee FUNCIONES_URL, SECRETO_ATAJO y TOKEN_RESUMEN de .env (o del entorno).
# Ojo: anota un gasto de verdad y luego lo deshace.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
: "${FUNCIONES_URL:?Falta FUNCIONES_URL, ej: https://TU-PROYECTO.supabase.co/functions/v1}"
: "${SECRETO_ATAJO:?Falta SECRETO_ATAJO}"
: "${TOKEN_RESUMEN:?Falta TOKEN_RESUMEN}"

FRASE="${1:-gasté 4500 en sushi y 2 lucas en un café}"
FALLAS=0

# llamar <título> <código esperado> <argumentos de curl...>
llamar() {
  local titulo="$1" esperado="$2"
  shift 2
  local salida codigo cuerpo
  salida=$(curl -sS --max-time 30 -w $'\n%{http_code}' "$@")
  codigo="${salida##*$'\n'}"
  cuerpo="${salida%$'\n'*}"
  if [[ "$codigo" == "$esperado" ]]; then
    printf '\n✅ %s → %s\n' "$titulo" "$codigo"
  else
    printf '\n❌ %s → %s (se esperaba %s)\n' "$titulo" "$codigo" "$esperado"
    FALLAS=$((FALLAS + 1))
  fi
  if [[ "$cuerpo" == "{"* ]] && command -v python3 >/dev/null; then
    printf '%s' "$cuerpo" | python3 -m json.tool --no-ensure-ascii
    printf '(%s bytes)\n' "$(printf '%s' "$cuerpo" | wc -c | tr -d ' ')"
  else
    printf '%s\n' "$cuerpo"
  fi
}

json_texto() { python3 -c 'import json,sys; print(json.dumps({"texto": sys.argv[1]}, ensure_ascii=False))' "$1"; }

llamar "registrar-gasto sin secreto" 401 \
  -X POST "$FUNCIONES_URL/registrar-gasto" \
  -H 'Content-Type: application/json' --data "$(json_texto "$FRASE")"

llamar "registrar-gasto: \"$FRASE\"" 200 \
  -X POST "$FUNCIONES_URL/registrar-gasto" \
  -H 'Content-Type: application/json' -H "X-Secreto: $SECRETO_ATAJO" \
  --data "$(json_texto "$FRASE")"

llamar "registrar-gasto sin montos" 422 \
  -X POST "$FUNCIONES_URL/registrar-gasto" \
  -H 'Content-Type: application/json' -H "X-Secreto: $SECRETO_ATAJO" \
  --data "$(json_texto "hola, cómo estás")"

llamar "resumen" 200 "$FUNCIONES_URL/resumen/$TOKEN_RESUMEN"

llamar "resumen con token incorrecto" 404 "$FUNCIONES_URL/resumen/token-incorrecto-0000000000000000000000"

llamar "deshacer sin secreto" 401 -X POST "$FUNCIONES_URL/deshacer"

llamar "deshacer" 200 -X POST "$FUNCIONES_URL/deshacer" -H "X-Secreto: $SECRETO_ATAJO"

llamar "resumen después de deshacer" 200 "$FUNCIONES_URL/resumen/$TOKEN_RESUMEN"

echo
if ((FALLAS)); then
  echo "❌ $FALLAS prueba(s) fallaron"
  exit 1
fi
echo "✅ Todo bien"
