#!/usr/bin/env bash
# Pruebas del backend (pytest) y e2e (Playwright) contra un Postgres desechable en 5433.
# Nunca toca la base de dev: la limpieza de pytest borra todas las filas de la base a la que apunte.
# El correo va a Mailpit local, nunca al SMTP real de Doppler dev.
set -uo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
CONTENEDOR=tahona-pruebas
export DATABASE_URL=postgresql://postgres:pruebas@localhost:5433/app
BACKEND_LOG="$(mktemp -t tahona-e2e-backend)"
BACKEND_PID=

limpiar() {
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null
  docker stop "$CONTENEDOR" >/dev/null 2>&1
}
trap limpiar EXIT

fallar() { echo "ERROR: $*" >&2; exit 1; }

docker info >/dev/null 2>&1 || fallar "Docker/OrbStack no está encendido"
lsof -iTCP:8000 -sTCP:LISTEN >/dev/null && fallar "el puerto 8000 está ocupado (¿backend de dev levantado?)"
# Playwright reutiliza un Vite ya abierto en 5173, que apunta a la API de dev y no a la del e2e
lsof -iTCP:5173 -sTCP:LISTEN >/dev/null && fallar "el puerto 5173 está ocupado (¿frontend de dev levantado?)"

echo "== Base desechable en 5433"
docker stop "$CONTENEDOR" >/dev/null 2>&1  # restos de una ejecución anterior
docker run -d --rm --name "$CONTENEDOR" -e POSTGRES_PASSWORD=pruebas -e POSTGRES_DB=app \
  -p 5433:5432 postgres:18 >/dev/null || fallar "no se pudo arrancar Postgres (¿5433 ocupado?)"
# Por TCP: mientras se inicializa, Postgres solo escucha por socket
until docker exec "$CONTENEDOR" pg_isready -h 127.0.0.1 -U postgres -q; do sleep 1; done

cd "$RAIZ/backend"
doppler run --preserve-env -- uv run alembic upgrade head || fallar "migración"

echo "== Backend (pytest)"
FASTAPI_ENV=development doppler run --preserve-env -- uv run pytest -q
BACKEND_RC=$?

echo "== E2E (Playwright)"
# pytest borra al superusuario: hay que volver a sembrar
doppler run --preserve-env -- uv run python app/initial_data.py || fallar "initial_data"
(cd "$RAIZ" && doppler run -- docker compose up -d mailpit >/dev/null) || fallar "no se pudo levantar Mailpit"

FASTAPI_ENV=development SMTP_HOST=localhost SMTP_PORT=1025 SMTP_TLS=false SMTP_SSL=false \
  SMTP_USER= SMTP_PASSWORD= doppler run --preserve-env -- \
  uv run fastapi run app/main.py --port 8000 >"$BACKEND_LOG" 2>&1 &
BACKEND_PID=$!
for _ in $(seq 1 60); do
  curl -sf http://localhost:8000/api/v1/utils/health-check/ >/dev/null && break
  kill -0 "$BACKEND_PID" 2>/dev/null || fallar "el backend del e2e no arrancó, ver $BACKEND_LOG"
  sleep 1
done

cd "$RAIZ/frontend"
bunx playwright install chromium >/dev/null  # no hace nada si ya está; necesario tras subir Playwright
VITE_API_URL=http://localhost:8000 doppler run --preserve-env -- bunx playwright test --reporter=line
E2E_RC=$?

echo
echo "== Resumen: backend $([ $BACKEND_RC = 0 ] && echo OK || echo FALLA) · e2e $([ $E2E_RC = 0 ] && echo OK || echo FALLA)"
[ $BACKEND_RC = 0 ] && [ $E2E_RC = 0 ]
