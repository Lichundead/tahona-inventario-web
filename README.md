# Tahona Inventario

Aplicación web de inventario para la Pastelería Tahona. Basada en [fastapi/full-stack-fastapi-template](https://github.com/fastapi/full-stack-fastapi-template): FastAPI + SQLModel + PostgreSQL en el backend, React 19 + TanStack Router/Query + Tailwind en el frontend.

## Requisitos

Instala estas herramientas una sola vez. Después de instalar cada una, cierra y vuelve a abrir la terminal, y comprueba que funciona con el comando de la última columna.

| Herramienta | Para qué sirve | Cómo instalarla | Comprobar |
| --- | --- | --- | --- |
| [Git](https://git-scm.com/downloads) | Descargar el código y subir cambios | En Windows, el instalador trae Git Bash, que sirve para los comandos `bash` de este README | `git --version` |
| [uv](https://docs.astral.sh/uv/getting-started/installation/) | Instala Python 3.14 y las dependencias del backend | macOS/Linux: `curl -LsSf https://astral.sh/uv/install.sh \| sh`<br>Windows (PowerShell): `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 \| iex"` | `uv --version` |
| [bun](https://bun.sh) | Instala las dependencias del frontend y lo arranca | macOS/Linux: `curl -fsSL https://bun.sh/install \| bash`<br>Windows (PowerShell): `powershell -c "irm bun.sh/install.ps1 \| iex"` | `bun --version` |
| Docker con Compose | Corre PostgreSQL y Mailpit sin instalarlos | Windows o macOS: [Docker Desktop](https://www.docker.com/products/docker-desktop/). En macOS también sirve [OrbStack](https://orbstack.dev), que es más liviano | `docker compose version` |
| [Doppler CLI](https://docs.doppler.com/docs/install-cli) | Guarda las contraseñas y claves de desarrollo y se las pasa al backend y a Docker | macOS: `brew install dopplerhq/cli/doppler`<br>Windows y Linux: sigue la [guía de instalación](https://docs.doppler.com/docs/install-cli) | `doppler --version` |

No hace falta instalar Python ni PostgreSQL por separado: uv descarga el Python correcto y Docker trae la base de datos. En macOS, `brew install docker` solo instala el comando `docker`, sin Compose ni el motor; usa Docker Desktop u OrbStack.

Doppler pide iniciar sesión con la cuenta que tiene el proyecto `tahona-inventario`.

## Configuración inicial

Esto se hace una vez, después de clonar.

1. Descarga el código y entra a la carpeta:

   ```bash
   git clone https://github.com/Lichundead/tahona-inventario-web.git
   cd tahona-inventario-web
   ```

2. Conecta la carpeta con Doppler y crea el `.env` del frontend:

   ```bash
   doppler login
   doppler setup --project tahona-inventario --config dev --no-interactive
   cp frontend/.env.example frontend/.env
   ```

   Los secretos del backend y de Docker están en Doppler, en la configuración `dev`, así que la carpeta principal no tiene `.env`. `doppler setup` conecta esta carpeta y todas sus subcarpetas, `backend/` incluida. El `.env` del frontend sigue siendo un archivo porque no tiene secretos; no se sube a GitHub. En PowerShell, usa `copy` en lugar de `cp`.

   Desde aquí, todo comando que use el backend, la base de datos o Docker va con `doppler run --` delante. Sin eso, el backend no encuentra la configuración. Para cambiar un valor usa `doppler secrets set`.

3. Arranca la base de datos y el servidor de correo de prueba. Abre Docker Desktop u OrbStack antes, porque el motor tiene que estar corriendo:

   ```bash
   doppler run -- docker compose up -d db mailpit
   ```

   La base de datos usa el puerto 5432. Si tienes otro PostgreSQL abierto (por ejemplo Postgres.app), ciérralo primero.

4. Instala el backend, crea las tablas y el usuario administrador:

   ```bash
   cd backend
   uv sync
   doppler run -- uv run bash scripts/prestart.sh
   ```

   Si `bash` no existe en tu terminal de Windows, corre por separado `doppler run -- uv run alembic upgrade head` y `doppler run -- uv run python app/initial_data.py`, que es lo mismo que hace `prestart.sh`.

5. Arranca el backend y deja esa terminal abierta:

   ```bash
   doppler run -- uv run fastapi dev
   ```

6. En otra terminal, desde la carpeta principal del proyecto, instala y arranca el frontend:

   ```bash
   bun install
   bun run dev
   ```

7. Abre http://localhost:5173 y entra con el usuario administrador. Su correo y su contraseña están en Doppler:

   ```bash
   doppler secrets get FIRST_SUPERUSER FIRST_SUPERUSER_PASSWORD --plain
   ```

La documentación interactiva de la API está en http://localhost:8000/docs.

Con la configuración `dev` actual, los correos que envía la aplicación (por ejemplo, recuperar contraseña) salen de verdad por Zoho, desde `no-reply@tahona.date`, y no llegan a Mailpit. Prueba con un correo tuyo.

## Día a día

Para volver a trabajar otro día, basta con los pasos 3, 5 y 6: `doppler run -- docker compose up -d db mailpit`, luego `doppler run -- uv run fastapi dev` en `backend/` y `bun run dev` en la carpeta principal. Para apagar la base de datos: `doppler run -- docker compose down` (los datos se conservan).

Al traer cambios de otra rama o de `main` que incluyan migraciones nuevas, tu base local no se actualiza sola: corre `doppler run -- uv run bash scripts/prestart.sh` en `backend/` (aplica las migraciones y crea el administrador si falta). En producción las aplica el despliegue (ver [despliegue.md](https://github.com/Tahona-Pasteleria/tahona-inventario-docs/blob/main/despliegue.md), en el repo privado de documentación).

Después de cambiar modelos o rutas del backend:

```bash
cd backend && doppler run -- uv run alembic revision --autogenerate -m "describe el cambio"
cd .. && doppler run -- bash scripts/generate-client.sh   # regenera frontend/src/client
```

Sin Docker: apunta `DATABASE_URL` a tu propio PostgreSQL, por ejemplo
`DATABASE_URL=postgresql://postgres:x@localhost:5433/app doppler run --preserve-env=DATABASE_URL -- uv run fastapi dev`. Hace falta `--preserve-env` porque Doppler pisa las variables que ya tengas definidas con sus propios valores.

Más detalles (todo en Docker, migraciones, plantillas de correo, prek) en [development.md](development.md). El despliegue está en [despliegue.md](https://github.com/Tahona-Pasteleria/tahona-inventario-docs/blob/main/despliegue.md), en el repo privado de documentación.

## Pruebas

Pruebas del backend: `cd backend && doppler run -- uv run bash scripts/test.sh` (sin bash: `cd backend && doppler run -- uv run pytest`).

> **Cuidado:** las pruebas del backend usan la misma base de datos que la aplicación, la de `DATABASE_URL` en Doppler. Al correrlas se borran **todos** los usuarios, categorías, productos, movimientos y alertas de tu base de desarrollo. Eso incluye al usuario administrador: para volver a entrar, corre `doppler run -- uv run python app/initial_data.py` en `backend/`, que lo crea de nuevo. Nunca las corras contra una base con datos que quieras conservar, y menos contra la de producción. Para usar otra base, pásala con `--preserve-env` como en el ejemplo de "Sin Docker", o usa la base desechable de [development.md](development.md#pruebas-en-una-base-desechable).

Pruebas del frontend (end-to-end, con Playwright):

1. La primera vez, instala el navegador que usan las pruebas: `cd frontend && bunx playwright install chromium`.
2. Arranca el backend (`doppler run -- uv run fastapi dev` en `backend/`). Playwright arranca solo el frontend; el backend tiene que estar corriendo.
3. Desde la carpeta principal: `bun run test`. Para ver las pruebas en una ventana: `bun run test:ui`.

Las pruebas end-to-end no borran nada, pero dejan en la base de datos los usuarios, categorías y productos que crean. Las de recuperar contraseña (`frontend/tests/reset-password.spec.ts`) buscan el correo en Mailpit, así que fallan mientras `dev` envíe por Zoho.

## Ramas y PR

`main` es lo próximo que irá a producción: se despliega al empujar una etiqueta de versión `vX.Y.Z` (ver [despliegue.md](https://github.com/Tahona-Pasteleria/tahona-inventario-docs/blob/main/despliegue.md), en el repo privado de documentación). Por eso los cambios van en una rama desde `main`, por ejemplo `feat/valor-unitario`, y entran con un PR, que corre las pruebas del backend y las de Playwright antes de fusionar.

Si dos ramas cambian la API y hay conflicto en `frontend/src/client/`, no lo resuelvas a mano: quédate con la versión de `main` y vuelve a correr `doppler run -- bash scripts/generate-client.sh`.

## Problemas frecuentes

| Mensaje | Causa y solución |
| --- | --- |
| `unknown shorthand flag: 'd' in -d` o `unknown command: docker compose` | Falta Docker Compose. Instala Docker Desktop u OrbStack. |
| `failed to connect to the docker API` | El motor de Docker no está corriendo. Abre Docker Desktop u OrbStack. |
| `port is already allocated` al arrancar `db` | Otro programa usa el puerto 5432. Cierra el otro PostgreSQL. |
| `Field required` con `SECRET_KEY` o `DATABASE_URL` al arrancar el backend, o `Variable not set` con `docker compose` | Falta `doppler run --` delante del comando, o la carpeta no está conectada a Doppler. `doppler configure` debe mostrar el proyecto `tahona-inventario` y la configuración `dev`; si no, repite el paso 2. |
| La página carga pero no puedes iniciar sesión | El backend no está corriendo, o falta `frontend/.env`. Revisa los pasos 2 y 5. |

## Dónde está cada cosa

| Qué | Dónde |
| --- | --- |
| Modelos y esquemas (Categoria, Producto, Transaccion, Alerta) | `backend/app/models.py` |
| Cálculo de stock, precio promedio, bloqueo de salidas concurrentes, alertas de stock mínimo | `backend/app/crud.py` |
| Endpoints `/api/v1/categorias`, `/productos`, `/transacciones`, `/alertas`, `/informes` | `backend/app/api/routes/` |
| Respuesta HTTP 409 a los errores de integridad (RT-06) | `backend/app/main.py` |
| Carga inicial desde Excel: lectura, validación y límites de tamaño | `backend/app/carga_inicial.py` |
| Plantilla de Excel para la carga inicial | `frontend/public/assets/plantilla_carga_inicial.xlsx` |
| Pruebas de los criterios de aceptación CA-02 a CA-10 y RNF-010 | `backend/tests/api/routes/test_inventario.py`, `backend/tests/crud/test_transaccion.py` |
| Páginas del frontend | `frontend/src/routes/_layout/` |
| Dashboard: tarjetas de resumen y pestañas de pendientes (Vencidos, Reponer, Por vencer) | `frontend/src/routes/_layout/index.tsx`, `frontend/src/components/Dashboard/Alertas.tsx` |
| Formato en pesos (`pesos`) y valor en bodega (`valor` = último precio × stock) | `frontend/src/components/Productos/formato.ts` |
| Informes en pantalla y exportación a PDF y Excel | `frontend/src/components/Informes/` |
| Componentes de cada página (por ejemplo, las columnas de la tabla de productos) | `frontend/src/components/<Dominio>/`, como `frontend/src/components/Productos/` |
| Pruebas end-to-end | `frontend/tests/` |
| Función de las pruebas end-to-end que crea categorías, productos y entradas por la API | `frontend/tests/utils/inventario.ts` |

## Documentación privada

El despliegue, las reglas de negocio, los planes y las tareas están en el repo privado [tahona-inventario-docs](https://github.com/Tahona-Pasteleria/tahona-inventario-docs). Ahí se explica de dónde vienen los códigos que citan el código y las pruebas (RN-03, RF-023, CA-10…), y qué se decidió fuera de la propuesta: carga inicial, precio unitario, lo que queda de cada lote y merma.
