# Desarrollo

Detalles técnicos que no hacen falta para arrancar el proyecto. La puesta en marcha está en el [README](README.md) y el despliegue en [deployment.md](deployment.md).

## Secretos y configuración

Los secretos de desarrollo están en Doppler, en el proyecto `tahona-inventario`, configuración `dev`. La carpeta principal no tiene `.env`: el backend lee la configuración de las variables de entorno que pone `doppler run --`. Por eso necesitan `doppler run --` todos los comandos que cargan la configuración del backend (servidor, Alembic, pytest, `prestart.sh`, `generate-client.sh`) y cualquier `docker compose`, aunque solo arranque `db`. Compose revisa el archivo completo y el servicio `backend` exige `POSTGRES_PASSWORD`, `SECRET_KEY` y otras variables. Los comandos de `uv sync` y `bun` no lo necesitan.

Doppler pisa las variables que ya tengas en la terminal. Para cambiar una sola sin tocar `dev`, pásala con `--preserve-env`:

```bash
DATABASE_URL=postgresql://postgres:x@localhost:5433/app doppler run --preserve-env=DATABASE_URL -- uv run pytest
```

La configuración `dev` es compartida: lo que cambies con `doppler secrets set` le llega a todo el equipo. Los secretos de producción no están en Doppler; se configuran en FastAPI Cloud y GitHub como explica [deployment.md](deployment.md). No pongas el `DATABASE_URL` de Neon en `dev`.

El frontend sí usa un archivo, `frontend/.env`, copiado de `frontend/.env.example`. Tiene `VITE_API_URL`, la API que usa el servidor de Vite, y `MAILPIT_HOST`, que usan las pruebas de Playwright para leer los correos. El frontend compilado no necesita `VITE_API_URL`, porque usa el mismo dominio que FastAPI.

## Todo en Docker Compose

Para correr el backend y el frontend compilado dentro de Docker:

```bash
doppler run -- docker compose run --rm backend bash scripts/prestart.sh
doppler run -- docker compose watch
```

Antes, apaga el `fastapi dev` local: los dos usan el puerto 8000. La primera vez tarda un minuto en arrancar todo; `docker compose logs backend` muestra cómo va.

| Qué | Dirección |
| --- | --- |
| Aplicación (frontend y API servidos por FastAPI) | http://localhost:8000 |
| Documentación de la API | http://localhost:8000/docs |
| Adminer, para ver la base de datos | http://localhost:8080 |
| Traefik, para ver las rutas del proxy | http://localhost:8090 |
| Mailpit | http://localhost:8025 |

`compose.yml` tiene la configuración común. `compose.override.yml` añade lo de desarrollo local (puertos, sincronización del código, recarga del backend, Mailpit y Playwright); Compose lo aplica solo. Dentro de Docker, el backend se conecta a la base de datos por el nombre del servicio, `db`, en lugar de `localhost`.

Para abrir una terminal en el contenedor del backend: `doppler run -- docker compose exec backend bash`.

## Frontend servido por FastAPI

Sin Docker, desde `frontend/`, `bun run build` compila el frontend en `backend/app/frontend`, y FastAPI lo sirve en http://localhost:8000. Hay que volver a compilar después de cada cambio en el frontend.

## Migraciones

Alembic toma los modelos de `backend/app/models.py`. Después de cambiar un modelo, desde `backend/`:

```bash
doppler run -- uv run alembic revision --autogenerate -m "describe el cambio"
doppler run -- uv run alembic upgrade head
```

Revisa el archivo que se crea en `backend/app/alembic/versions/` y súbelo con el resto del cambio. `prestart.sh` también ejecuta `alembic upgrade head`.

## Pruebas del backend

`backend/scripts/test.sh` corre pytest con cobertura y deja el informe en `backend/htmlcov/index.html`. Las pruebas vacían la base de datos a la que apunten (ver el aviso del README).

Con el stack de Docker arrancado, también se pueden correr dentro del contenedor. Los argumentos se pasan a pytest; `-x` para en el primer error:

```bash
doppler run -- docker compose exec backend bash scripts/tests-start.sh -x
```

`scripts/test.sh`, en la carpeta principal, construye el stack, corre las pruebas dentro y al final ejecuta `docker compose down -v`, que borra el volumen de la base de datos local con todos sus datos.

## Carga inicial desde Excel

`POST /api/v1/productos/carga-inicial` lee la plantilla `frontend/public/assets/plantilla_carga_inicial.xlsx`, con las hojas «Productos» y «Stock inicial». Con `confirmar=false` solo revisa el archivo: devuelve cuántas categorías, productos y lotes crearía, o los errores de cada fila. Con `confirmar=true`, si no hay errores, lo guarda en una sola transacción. Solo la puede usar el superusuario. La lógica está en `backend/app/carga_inicial.py`; si cambias las columnas de la plantilla, cambia ese archivo y sus pruebas en el mismo PR.

Un `.xlsx` es un zip, así que 5 MB comprimidos pueden ser cientos de MB de datos. Además, openpyxl recorre una hoja entera al abrirla si el archivo no declara su tamaño. Para que un archivo así no ocupe el servidor hay tres límites:

| Límite | Dónde está | Respuesta |
| --- | --- | --- |
| 5 MB de archivo | `MAX_PLANTILLA`, en `backend/app/api/routes/productos.py` | 413 |
| 20 MB descomprimido | `MAX_XML`, en `carga_inicial.py` | Error «El archivo tiene demasiados datos» |
| 5000 filas por hoja | `MAX_FILAS`, en `carga_inicial.py` | Error con el nombre de la hoja |

FastAPI lee el cuerpo completo antes de llamar a la ruta, y antes de comprobar el login. Por eso `limitar_plantilla`, en `backend/app/main.py`, rechaza la petición con un 413 si la cabecera `Content-Length` pasa de 5 MB más 64 KB de margen para el multipart. Una subida sin `Content-Length` llega a la ruta, que deja de leer al pasar los 5 MB. La plantilla vacía ocupa unos 2 MB descomprimida.

## Caché del navegador

`security_headers`, en `backend/app/main.py`, decide cuánto guarda el navegador cada archivo:

- Los JS y CSS de `/assets/` se guardan un año sin volver a preguntar. Vite pone un hash en su nombre, así que cada versión tiene un nombre distinto.
- `index.html`, que el backend devuelve para cualquier ruta del frontend, y lo que viene de `frontend/public/` (las rutas de `SIN_HASH`) cambian sin cambiar de nombre. Salen con `Cache-Control: no-cache`: el navegador pregunta en cada visita y, si nada cambió, recibe un 304 sin cuerpo.

Sin `Cache-Control`, el navegador guarda esos archivos por su cuenta, más o menos un 10 % del tiempo que llevan sin cambiar. Así, tras un despliegue seguía mostrando el `index.html` anterior, que pedía los JS anteriores, y la versión vieja funcionaba entera hasta que alguien borraba los datos del sitio. Si añades un archivo a `frontend/public/assets/`, añádelo también a `SIN_HASH`.

## Cliente del frontend

`frontend/src/client/` se genera a partir del OpenAPI del backend. Después de cambiar rutas o esquemas, desde la carpeta principal:

```bash
doppler run -- bash scripts/generate-client.sh
```

Sube los cambios del cliente en el mismo PR.

## Plantillas de correo

Los correos se escriben con [React Email](https://react.email) en `packages/react-email/`: `emails/` tiene un componente por correo y `ui/` los componentes compartidos. El HTML que envía la aplicación está en `backend/app/email-templates/` y se genera desde esos componentes, así que no se edita a mano.

Para ver los correos mientras los editas: `bun run email:dev`. Al terminar, regenera las plantillas con `bun run email:export`.

Los valores que pone el backend se declaran como variables de Jinja en las props del componente, por ejemplo `username = "{{ username }}"`. El contexto de cada correo se arma en las funciones `generate_*_email()` de `backend/app/utils.py`, así que una variable nueva también hay que añadirla ahí.

## Revisión antes de cada commit

[prek](https://prek.j178.dev/) revisa y formatea el código antes de cada commit, con la configuración de `.pre-commit-config.yaml`. Para instalarlo, desde la carpeta principal:

```bash
uv run prek install -f
```

Si prek cambia algún archivo, vuelve a añadirlo con `git add` y repite el commit. Para revisar todo el proyecto sin hacer commit: `uv run prek run --all-files`.
