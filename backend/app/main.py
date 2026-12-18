import logging
import secrets
from pathlib import Path
from typing import Any

import sentry_sdk
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from fastapi.routing import APIRoute
from sentry_sdk.integrations.logging import LoggingIntegration
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

from app.api.deps import get_current_user
from app.api.main import api_router
from app.core.config import settings
from app.core.db import engine

FRONTEND_DIR = Path(__file__).parent / "frontend"


def custom_generate_unique_id(route: APIRoute) -> str:
    return f"{route.tags[0]}-{route.name}"


es_desarrollo = settings.FASTAPI_ENV == "development"


def limpiar_peticion(event: Any, _hint: Any) -> Any:
    """Quita de los eventos de Sentry el token y el correo de las URL.

    El token de /reset-password?token= va en la query y el correo en la ruta de
    /password-recovery/{email}; Sentry los guardaría tal cual. La cabecera
    Authorization ya la tapa Sentry sin send_default_pii.
    """
    request = event.get("request") or {}
    request.pop("query_string", None)
    url = request.get("url")
    if isinstance(url, str) and "/password-recovery/" in url:
        request["url"] = (
            url.split("/password-recovery/")[0] + "/password-recovery/[correo]"
        )
    return event


if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=str(settings.SENTRY_DSN),
        environment="development" if es_desarrollo else "production",
        # Todas las trazas en local; en producción una de cada 10 para no gastar cuota
        traces_sample_rate=1.0 if es_desarrollo else 0.1,
        enable_logs=True,
        # Solo WARNING o más: el log de acceso de uvicorn (INFO) trae la ruta
        # completa, con el token de /reset-password?token= y el correo de
        # /password-recovery/{email}
        integrations=[LoggingIntegration(sentry_logs_level=logging.WARNING)],
        # Ni cuerpos de petición ni variables locales: el filtro de Sentry no tapa
        # new_password ni current_password, que irían en claro si esas rutas fallan
        max_request_body_size="never",
        include_local_variables=False,
        before_send=limpiar_peticion,
        before_send_transaction=limpiar_peticion,
    )

OPENAPI_URL = f"{settings.API_V1_STR}/openapi.json"

CARGA_INICIAL = f"{settings.API_V1_STR}/productos/carga-inicial"
# El JSON más grande que manda el frontend no llega a 1 KB
MAX_CUERPO = 64 * 1024

app = FastAPI(
    title=settings.PROJECT_NAME,
    # FastAPI lee todo el cuerpo (JSON o multipart) antes de llamar a la ruta y
    # antes del login: sin tope, un JSON de 50 MB sin token ocupa ~300 MB y tumba
    # la réplica (500 MiB). Este tope cuenta los bytes que llegan, así que vale
    # también para peticiones chunked sin Content-Length. La carga inicial tiene
    # el suyo en la ruta
    max_body_size=MAX_CUERPO,
    # Sin esquema no hay /docs ni /redoc. En producción solo los usan los bots;
    # scripts/generate-client.sh corre con FASTAPI_ENV=development
    openapi_url=OPENAPI_URL if es_desarrollo else None,
    generate_unique_id_function=custom_generate_unique_id,
)

SOLO_DESARROLLO = ("/docs", "/redoc", OPENAPI_URL)


def es_ruta_de_escaner(path: str, *, desarrollo: bool) -> bool:
    """Rutas que solo piden los escáneres de vulnerabilidades (WordPress, .env,
    .git...). El frontend responde a cualquier ruta con index.html y un 200, y
    con un 200 el escáner sigue probando. Las rutas del frontend no llevan punto:
    los archivos están en /assets/, y la API sí puede llevarlo (un correo en
    /password-recovery/{email})."""
    if path.startswith(SOLO_DESARROLLO):
        return not desarrollo
    if path.startswith(("/assets/", "/api/")) or path == "/robots.txt":
        return False
    return "." in path or path.startswith("/wp-")


@app.middleware("http")
async def bloquear_escaneres(request: Request, call_next: Any) -> Response:
    # Se define antes que security_headers para que esta, que va por fuera,
    # también ponga sus cabeceras en el 404
    path = request.url.path
    bloquear = es_ruta_de_escaner(path, desarrollo=es_desarrollo)
    if bloquear:
        return JSONResponse(status_code=404, content={"detail": "Not Found"})
    response: Response = await call_next(request)
    return response


# Sin robots.txt los buscadores entienden que pueden rastrear todo; una app de
# inventario no tiene nada que indexar
@app.get("/robots.txt", include_in_schema=False, tags=["frontend"])
def robots() -> PlainTextResponse:
    return PlainTextResponse("User-agent: *\nDisallow: /\n")


def _es_superusuario(autorizacion: str) -> bool:
    if not autorizacion.startswith("Bearer "):
        return False
    try:
        with Session(engine) as session:
            user = get_current_user(session, autorizacion.removeprefix("Bearer "))
    except HTTPException:
        return False
    return user.is_superuser


@app.middleware("http")
async def limitar_carga_inicial(request: Request, call_next: Any) -> Response:
    # La ruta de carga inicial admite 5 MB, pero solo un superusuario la usa: sin
    # su token, el tope de siempre, antes de leer el cuerpo. Sin Content-Length
    # no se sabe cuánto llega, así que también se corta
    if request.url.path == CARGA_INICIAL:
        largo = request.headers.get("content-length", "")
        if not (largo.isdigit() and int(largo) <= MAX_CUERPO) and not (
            await run_in_threadpool(
                _es_superusuario, request.headers.get("authorization", "")
            )
        ):
            return JSONResponse(
                status_code=413, content={"detail": "La petición es demasiado grande"}
            )
    response: Response = await call_next(request)
    return response


# El frontend solo carga recursos propios. Los estilos inline son de Radix y
# sonner, que los ponen desde JS.
CSP = (
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; "
    # Cloudflare (Bot Fight Mode) inyecta un script inline en el HTML y le pone
    # el nonce que lee de esta cabecera; uno nuevo por respuesta, impredecible
    "script-src 'self' 'nonce-{}'"
)


# Lo que viene de frontend/public/ no lleva hash en el nombre
SIN_HASH = ("/assets/images/", "/assets/plantilla_carga_inicial.xlsx")


@app.middleware("http")
async def security_headers(request: Request, call_next: Any) -> Response:
    response: Response = await call_next(request)
    response.headers["Strict-Transport-Security"] = "max-age=31536000"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    # La URL de /reset-password lleva el token: que no salga a otros sitios
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    # /docs y /redoc cargan Swagger desde un CDN con scripts inline
    if not request.url.path.startswith(("/docs", "/redoc")):
        response.headers["Content-Security-Policy"] = CSP.format(
            secrets.token_urlsafe(16)
        )
    # Vite pone un hash en el nombre de /assets/*: el navegador no tiene que
    # revalidarlos. index.html y lo de SIN_HASH cambian sin cambiar de nombre:
    # sin Cache-Control el navegador los guarda por su cuenta (una fracción de lo
    # que llevan sin cambiar) y tras un despliegue sigue mostrando la versión
    # vieja. no-cache le obliga a preguntar; si nada cambió, recibe un 304. Un
    # hash viejo cae en 404 o en el fallback a index.html (text/html)
    path = request.url.path
    if response.headers.get("content-type", "").startswith("text/html") or (
        path.startswith(SIN_HASH)
    ):
        response.headers["Cache-Control"] = "no-cache"
    elif response.status_code in (200, 304) and path.startswith("/assets/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_HOST],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# RT-06: cuando PostgreSQL rechaza una operación por una restricción, la API
# responde 409 con un mensaje legible en vez de un error 500. Los mensajes van
# en español porque el frontend los muestra tal cual al usuario.
INTEGRITY_MESSAGES = {
    # 23001: ON DELETE RESTRICT (borrar una categoría con productos o un producto
    # con movimientos). 23503: otras claves foráneas. 23505: valor único
    # repetido, como el nombre de una categoría o un producto
    "23001": "No se puede completar: el registro tiene datos asociados",
    "23503": "No se puede completar: el registro tiene datos asociados",
    "23505": "Ya existe un registro con ese nombre",
}


@app.exception_handler(IntegrityError)
async def integrity_error_handler(_: Request, exc: IntegrityError) -> JSONResponse:
    # sqlstate es el código de error de PostgreSQL que trae el driver psycopg
    sqlstate = getattr(exc.orig, "sqlstate", None)
    detail = INTEGRITY_MESSAGES.get(sqlstate or "", "Los datos no son válidos")
    return JSONResponse(status_code=409, content={"detail": detail})


app.include_router(api_router, prefix=settings.API_V1_STR)
app.frontend("/", directory=FRONTEND_DIR)
