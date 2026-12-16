# Despliegue

La aplicación se despliega gratis con tres servicios:

| Pieza | Servicio | Qué hace |
|---|---|---|
| Aplicación (API + frontend) | [FastAPI Cloud](https://fastapicloud.com), plan Hobby | El backend sirve también el frontend compilado, en el mismo dominio |
| Base de datos | [Neon](https://neon.com), plan Free | PostgreSQL |
| Despliegue y copias | GitHub Actions | `deploy.yml` despliega al empujar una etiqueta de versión; `backup.yml` hace una copia diaria |

> **Peligro: las pruebas borran la base de datos.** `pytest` vacía todas las tablas al
> terminar y `scripts/test.sh` borra el volumen de Docker. Nunca pongas el `DATABASE_URL`
> de Neon en la configuración `dev` de Doppler ni lances las pruebas contra él.

## Límites del plan gratuito

- **FastAPI Cloud Hobby:** 180 horas de réplica al mes, 0.1 CPU y 500 MiB. Cuando nadie usa la app, se apaga y no gasta horas; la primera petición después tarda unos segundos. Los logs duran 1 día. La documentación no dice qué pasa al gastar las 180 horas: revisa el consumo en el panel las primeras semanas.
- **Neon Free:** 1 GB de almacenamiento por proyecto, de sobra para el inventario.
- **Copias:** se guardan 14 días. GitHub desactiva los workflows programados de un repositorio público tras 60 días sin actividad; si eso pasa, vuelve a activarlo en la pestaña **Actions**.

## Configuración inicial (una sola vez)

### 1. Neon

1. Crea un proyecto en Neon con PostgreSQL 18 o anterior (la copia usa `pg_dump` 18).
2. Copia la cadena de conexión (`postgresql://...`). Es el `DATABASE_URL`.

### 2. FastAPI Cloud

1. Crea una aplicación. En **Settings → Build & Deploy → Root Directory** pon `backend`.
2. Conecta Neon con la [integración de Neon](https://fastapicloud.com/docs/integrations/neon-integration/). Crea el secreto `DATABASE_URL` sola.
3. Añade estas variables de entorno:
   - `PROJECT_NAME`: `Tahona Inventario`
   - `FIRST_SUPERUSER`: el correo del primer superusuario
   - `FRONTEND_HOST`: la URL pública de la app, por ejemplo `https://tahona-inventario.fastapicloud.dev`
   - Opcional: `SENTRY_DSN` para recibir los errores (recomendado: los logs solo duran 1 día), `DIAS_AVISO_CADUCIDAD`, y las variables del correo (ver [Correo](#correo-opcional)).
4. Añade como **secretos**:
   - `SECRET_KEY`
   - `FIRST_SUPERUSER_PASSWORD`
   - Opcional: `SMTP_PASSWORD` (la contraseña del servidor de correo)

   Genera valores seguros con:

   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

### 3. GitHub

En el repositorio, **Settings → Secrets and variables → Actions**.

**Variables:** `PROJECT_NAME` y `FIRST_SUPERUSER`, con los mismos valores que en FastAPI Cloud.

**Secretos:**

| Secreto | Valor |
|---|---|
| `DATABASE_URL` | La cadena de conexión de Neon |
| `SECRET_KEY` | El mismo que en FastAPI Cloud |
| `FIRST_SUPERUSER_PASSWORD` | La misma que en FastAPI Cloud |
| `FASTAPI_CLOUD_TOKEN` y `FASTAPI_CLOUD_APP_ID` | Los da el comando de abajo |
| `BACKUP_PASSPHRASE` | Una contraseña al azar para cifrar las copias, generada con el mismo comando que `SECRET_KEY` |

Para el token de despliegue:

```bash
uv run fastapi login
uv run fastapi cloud setup-ci --secrets-only --app-id <id-de-la-app>
```

Si tienes `gh` instalado, guarda los dos secretos solo; si no, los imprime para copiarlos. El token caduca a los 365 días: vuelve a ejecutar el comando antes.

> **Guarda `BACKUP_PASSPHRASE` también fuera de GitHub** (en un gestor de contraseñas).
> GitHub no deja leer un secreto después de guardarlo, y sin esa contraseña las copias
> no se pueden abrir.

> **No uses una contraseña inventada.** El repositorio es público: cualquier cuenta de
> GitHub puede descargar las copias y probar contraseñas en su equipo sin límite. Solo
> la contraseña protege los correos, los hashes de contraseña y el inventario.
> Si la cambias, guarda también la anterior durante 14 días: las copias ya hechas
> siguen cifradas con ella.

## Correo (opcional)

La app envía dos correos: el enlace de **¿Olvidaste tu contraseña?** y la bienvenida al crear un usuario (con el usuario y el enlace, nunca la contraseña).

Sin correo configurado la app funciona igual: la bienvenida no se envía y **¿Olvidaste tu contraseña?** responde que hay que pedir a la administración que cambie la contraseña.

Sirve el servidor SMTP que prefieras: el del proveedor de correo del dominio (Zoho, Google Workspace), una cuenta de Gmail o un servicio de envío. Usa una cuenta dedicada a la app, no una personal. En FastAPI Cloud, añade estas variables de entorno:

| Variable | Valor |
|---|---|
| `SMTP_HOST` | El servidor, por ejemplo `smtp.zoho.com` o `smtp.gmail.com` |
| `SMTP_PORT` | `587` en casi todos los servidores. `465` también funciona, con los cambios de abajo |
| `SMTP_USER` | El usuario con el que se inicia sesión en el servidor, casi siempre la dirección de correo |
| `EMAILS_FROM_EMAIL` | La dirección que ven los usuarios como remitente. Muchos servidores solo aceptan la misma de `SMTP_USER` y cambian o rechazan cualquier otra |
| `EMAILS_FROM_NAME` | Opcional: el nombre que ven los usuarios (por defecto, `PROJECT_NAME`) |

Y como **secreto**, `SMTP_PASSWORD`. Si la cuenta tiene verificación en dos pasos, el proveedor suele pedir una contraseña de aplicación en lugar de la normal.

`SMTP_TLS` vale `True` por defecto, que es lo que pide el puerto 587. Para el puerto 465 pon `SMTP_TLS` en `False` y `SMTP_SSL` en `True`.

Con Gmail hay que crear la contraseña de aplicación en https://myaccount.google.com/apppasswords, desde la misma cuenta `@gmail.com` que envía. Una cuenta normal envía unos 500 correos al día; si se pasa, Gmail deja de enviar unas 24 horas. Google revoca las contraseñas de aplicación cuando cambias la contraseña de la cuenta, y después hay que crear otra y actualizar `SMTP_PASSWORD`.

Para comprobarlo después de desplegar, entra como superusuario en `https://<tu-app>/docs` y usa `POST /api/v1/utils/test-email/` con tu correo.

## Desplegar

Fusionar un PR en `main` no despliega: se despliega al empujar una etiqueta `vX.Y.Z` que apunte a un commit de `main`. Así varios PRs (los de Dependabot, por ejemplo) salen en un solo despliegue. Para publicar lo que haya en `main`:

```bash
gh release create v1.5.0 --target main --generate-notes
```

Eso crea la etiqueta y una release con la lista de PRs incluidos. Con git solo: `git switch main && git pull && git tag v1.5.0 && git push origin v1.5.0`.

Al recibir la etiqueta, `deploy.yml`:

1. Comprueba que el commit está en `main`. Si no, se detiene sin tocar Neon.
2. Ejecuta los tests del backend (`test-backend.yml`) y los de Playwright (`playwright.yml`) a la vez. Si alguno falla, se detiene: no migra ni despliega. Con los de Playwright, el despliegue tarda unos 5 minutos.
3. Compila el frontend en `backend/app/frontend` (`.fastapicloudignore` lo incluye en la subida aunque esté en `.gitignore`), con el número de versión de la etiqueta.
4. Ejecuta `backend/scripts/prestart.sh` contra Neon: aplica las migraciones y crea el superusuario si no existe.
5. Despliega con `fastapi deploy`.

También se puede lanzar a mano desde **Actions → Deploy → Run workflow**, eligiendo `main` o una etiqueta. Volver a una etiqueta anterior solo funciona si desde entonces no se añadieron migraciones: `alembic upgrade head` falla con una revisión que el código viejo no conoce y el despliegue se detiene antes de subir nada.

### Número de versión

El pie de página muestra la etiqueta sin la `v` (`v1.5.0` → `1.5.0`). En local sale `dev`. El campo `version` de `frontend/package.json` ya no se usa. Elige el número según lo que cambie para quien usa la app desde la versión anterior:

| Cambio | Ejemplo |
|---|---|
| Arreglo, sin nada nuevo que aprender | `1.2.0` → `1.2.1` |
| Función nueva o algo que se usa distinto | `1.2.1` → `1.3.0` |
| Cambio grande que obliga a reaprender la app o a migrar datos a mano | `1.3.0` → `2.0.0` |

Si desde la última etiqueta solo cambiaron dependencias, documentación, tests o CI, no hace falta desplegar; cuando sí, cuenta como arreglo.

### Comprobar el despliegue

1. `https://<tu-app>/api/v1/utils/health-check/` responde `true`.
2. `https://<tu-app>/` muestra la pantalla de login. Si sale un 404, el frontend no se subió: revisa `.fastapicloudignore` y el log del paso **Deploy to FastAPI Cloud**.
3. Entra con el superusuario y registra un movimiento de prueba.
4. El pie de página muestra el número de versión nuevo. Si sale el anterior, el navegador tiene la página vieja: recarga.

Si la consola del navegador muestra `Executing inline script violates the following Content Security Policy directive 'default-src 'self''`, el script bloqueado no viene de la app: el frontend no tiene scripts inline. Si el dominio pasa por Cloudflare, lo más probable es que lo inserte Cloudflare (la detección de bots con JavaScript, Rocket Loader o Email Obfuscation); si no, una extensión del navegador. Abre la app en una ventana privada sin extensiones y busca en el HTML de la respuesta un `<script>` que no esté en `backend/app/frontend/index.html`. Si es de Cloudflare, desactiva esa función en su panel. No añadas a la CSP el hash que propone el navegador: deja de servir en cuanto cambie el contenido del script.

## Volver a la versión anterior

FastAPI Cloud aún no tiene botón de rollback. Revierte el commit en `main` (`git revert <commit>` en un PR) y el workflow despliega la versión anterior.

Si ese despliegue traía una migración, el código anterior puede no funcionar con la base de datos nueva. Deshaz la migración desde tu máquina, con el `DATABASE_URL` de Neon solo en ese comando. `--preserve-env` hace que Doppler use ese valor en lugar del de `dev`:

```bash
cd backend
DATABASE_URL='postgresql://...' doppler run --preserve-env=DATABASE_URL -- uv run alembic downgrade -1
```

## Copias de seguridad

`backup.yml` corre cada día a las 2:00 a. m. (hora de Colombia) y se puede lanzar a mano desde **Actions → Backup DB → Run workflow**. Cada copia es un artefacto `db-backup-<n>` con el archivo `backup.dump.gpg`: un `pg_dump` cifrado con `BACKUP_PASSPHRASE`.

### Restaurar una copia

1. Descarga el artefacto desde la ejecución del workflow y descomprímelo.
2. Restaura (borra y vuelve a crear las tablas de la base de datos de destino):

   ```bash
   gpg -d backup.dump.gpg \
     | docker run --rm -i postgres:18 pg_restore --clean --if-exists --no-owner -d 'postgresql://...'
   ```

   `gpg` pide la `BACKUP_PASSPHRASE`. Para practicar, restaura primero en la base de datos local (`postgresql://postgres:<contraseña>@host.docker.internal:5432/app`).
