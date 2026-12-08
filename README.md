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

Para Doppler también necesitas una cuenta con acceso al proyecto `tahona-inventario`. Pide la invitación antes de empezar.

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

   Desde aquí, todo comando que use el backend, la base de datos o Docker va con `doppler run --` delante. Sin eso, el backend no encuentra la configuración. Para cambiar un valor usa `doppler secrets set`, pero ten en cuenta que `dev` es compartida: el cambio le llega a todo el equipo.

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

Al traer cambios de otra rama o de `main` que incluyan migraciones nuevas, tu base local no se actualiza sola: corre `doppler run -- uv run bash scripts/prestart.sh` en `backend/` (aplica las migraciones y crea el administrador si falta). En producción las aplica el despliegue (ver [deployment.md](deployment.md)).

Después de cambiar modelos o rutas del backend:

```bash
cd backend && doppler run -- uv run alembic revision --autogenerate -m "describe el cambio"
cd .. && doppler run -- bash scripts/generate-client.sh   # regenera frontend/src/client
```

Sin Docker: apunta `DATABASE_URL` a tu propio PostgreSQL, por ejemplo
`DATABASE_URL=postgresql://postgres:x@localhost:5433/app doppler run --preserve-env=DATABASE_URL -- uv run fastapi dev`. Hace falta `--preserve-env` porque Doppler pisa las variables que ya tengas definidas con sus propios valores.

Más detalles (todo en Docker, migraciones, plantillas de correo, prek) en [development.md](development.md). El despliegue está en [deployment.md](deployment.md).

## Pruebas

Pruebas del backend: `cd backend && doppler run -- uv run bash scripts/test.sh` (sin bash: `cd backend && doppler run -- uv run pytest`).

> **Cuidado:** las pruebas del backend usan la misma base de datos que la aplicación, la de `DATABASE_URL` en Doppler. Al correrlas se borran **todos** los usuarios, categorías, productos, movimientos y alertas de tu base de desarrollo. Eso incluye al usuario administrador: para volver a entrar, corre `doppler run -- uv run python app/initial_data.py` en `backend/`, que lo crea de nuevo. Nunca las corras contra una base compartida o con datos que quieras conservar. Para usar otra base, pásala con `--preserve-env` como en el ejemplo de "Sin Docker", o usa la base desechable de [development.md](development.md#pruebas-en-una-base-desechable).

Pruebas del frontend (end-to-end, con Playwright):

1. La primera vez, instala el navegador que usan las pruebas: `cd frontend && bunx playwright install chromium`.
2. Arranca el backend (`doppler run -- uv run fastapi dev` en `backend/`). Playwright arranca solo el frontend; el backend tiene que estar corriendo.
3. Desde la carpeta principal: `bun run test`. Para ver las pruebas en una ventana: `bun run test:ui`.

Las pruebas end-to-end no borran nada, pero dejan en la base de datos los usuarios, categorías y productos que crean. Las de recuperar contraseña (`frontend/tests/reset-password.spec.ts`) buscan el correo en Mailpit, así que fallan mientras `dev` envíe por Zoho.

## Trabajo en equipo

El trabajo pendiente está repartido en [`tasks/plan.md`](tasks/plan.md), en la sección "Reparto del equipo": quién hace cada tarea y las reglas para no pisarse. El detalle de cada tarea, con sus criterios de aceptación, está en [`tasks/todo.md`](tasks/todo.md).

- Una rama y un PR por tarea, creados desde `main`, por ejemplo `feat/t04-entradas`. Antes de abrir el PR: `git pull --rebase origin main`.
- Si hay conflicto en `frontend/src/client/`, no lo resuelvas a mano: quédate con la versión de `main` y vuelve a correr `bash scripts/generate-client.sh`.
- Al terminar una tarea, marca sus casillas en `tasks/todo.md` dentro del mismo PR.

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
| Cálculo de stock, bloqueo de salidas concurrentes, alertas de stock mínimo | `backend/app/crud.py` |
| Endpoints `/api/v1/categorias`, `/productos`, `/transacciones`, `/alertas`, `/informes` | `backend/app/api/routes/` |
| Respuesta HTTP 409 a los errores de integridad (RT-06) | `backend/app/main.py` |
| Carga inicial desde Excel: lectura, validación y límites de tamaño | `backend/app/carga_inicial.py` |
| Plantilla de Excel para la carga inicial | `frontend/public/assets/plantilla_carga_inicial.xlsx` |
| Pruebas de los criterios de aceptación CA-02 a CA-10 y RNF-010 | `backend/tests/api/routes/test_inventario.py`, `backend/tests/crud/test_transaccion.py` |
| Páginas del frontend | `frontend/src/routes/_layout/` |
| Dashboard: tarjetas de resumen y pestañas de pendientes (Vencidos, Reponer, Por vencer) | `frontend/src/routes/_layout/index.tsx`, `frontend/src/components/Dashboard/Alertas.tsx` |
| Formato en pesos (`pesos`) y valor en bodega (`valor` = precio × stock) | `frontend/src/components/Productos/columns.tsx` |
| Informes en pantalla y exportación a PDF y Excel | `frontend/src/components/Informes/` |
| Componentes de cada página (por ejemplo, las columnas de la tabla de productos) | `frontend/src/components/<Dominio>/`, como `frontend/src/components/Productos/` |
| Pruebas end-to-end | `frontend/tests/` |
| Función de las pruebas end-to-end que crea categorías, productos y entradas por la API | `frontend/tests/utils/inventario.ts` |
| Plan, reparto del equipo y lista de tareas | `tasks/plan.md`, `tasks/todo.md` |

## Decisiones respecto a la propuesta

- RT-01: la plantilla ya no usa Copier, así que se copió con "Use this template".
- RN-03: las cantidades siguen siendo enteras. Cada producto tiene un campo `unidad` (bulto, botella, unidad) para saber qué se cuenta.
- RF-019 y CA-10: la Tabla 14 de la propuesta trata el ajuste como un tercer tipo de transacción. Aquí un ajuste es una entrada o salida con `es_ajuste = true`, que solo registra el superusuario, y su cantidad siempre es positiva.
- RF-023: cada producto tiene `alerta_caducidad`, activada por defecto, y con ella cada entrada exige `fecha_vencimiento`. Cuando un lote vence en `DIAS_AVISO_CADUCIDAD` días o menos (5 por defecto, en Doppler) y el producto tiene stock, se genera una alerta de caducidad, una sola por lote. Se revisa al consultar `/alertas`, después de cada movimiento y al editar el producto. La alerta se cierra cuando el producto se queda sin stock o cuando se le desactiva `alerta_caducidad`, no al pasar la fecha. Un lote cuya alerta ya se cerró no vuelve a avisar, ni siquiera si se reactiva `alerta_caducidad`. Los ajustes no llevan fecha de vencimiento, así que no generan alertas de lote. `GET /alertas` devuelve la fecha y la cantidad del lote de cada alerta, y el dashboard pone en la pestaña Vencidos los lotes cuya fecha es anterior a hoy, con la fecha local del navegador; el resto va en Por vencer. El "hoy" con que el backend genera las alertas se calcula en UTC: en Colombia, a partir de las 19:00 ya cuenta el día siguiente, así que el aviso puede llegar unas horas antes. No se sabe qué lote consumió cada salida, así que la alerta usa el stock total del producto.
- RT-06: la propuesta menciona el código `23503`, pero PostgreSQL responde `23001` cuando un `ON DELETE RESTRICT` bloquea un borrado. La API responde 409 en los dos casos.
- RN-13: no hay registro abierto. Se quitaron `/users/signup` y la opción de que cada usuario elimine su propia cuenta.
- Carga inicial: no estaba en la propuesta. En "Mi cuenta", el superusuario descarga una plantilla de Excel, la llena con los productos y el stock que hay hoy, y la sube. La app primero la revisa sin guardar y, al confirmar, guarda todo o nada. Rechaza los productos que ya existen. Las categorías se comparan sin distinguir mayúsculas: «harinas» en la hoja usa la categoría «Harinas» que ya existe.
- Precio unitario y valor: no estaban en la propuesta. Cada producto tiene `precio_unitario`, el costo de una unidad en pesos colombianos sin centavos (entero, mayor o igual a 0; 0 significa "sin precio"). El valor en bodega es precio × stock y lo calcula el frontend, porque la API ya devuelve los dos. Se ve en Productos (columna Valor y total de lo filtrado), en el dashboard (Valor del inventario) y en Informes (Valor final por producto y Valor al cierre, también en el PDF y el Excel). Siempre se usa el precio de hoy: no hay historial de precios ni costo por lote, así que en un periodo pasado el valor es una aproximación. Los productos sin precio no suman y se cuentan aparte.
