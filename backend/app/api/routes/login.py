import logging
import threading
import time
from collections import defaultdict
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm

from app import crud
from app.api.deps import CurrentUser, SessionDep
from app.core import security
from app.core.config import settings
from app.models import Message, NewPassword, Token, User, UserPublic, UserUpdate
from app.utils import (
    generate_password_reset_token,
    generate_reset_password_email,
    send_email,
    verify_password_reset_token,
)

router = APIRouter(tags=["login"])

# Contra la fuerza bruta: tras MAX_FALLOS contraseñas incorrectas para un correo
# desde una IP, esa IP no puede entrar con ese correo durante VENTANA_FALLOS
# segundos. Contar por correo + IP evita que un tercero deje fuera al dueño;
# MAX_FALLOS_CORREO, sumando todas las IP, acota un ataque desde muchas IP o con
# la IP falsificada (ver ip_cliente).
# shortcut: en memoria, por réplica (hasta 3 en FastAPI Cloud Hobby) y se borra al
# escalar a cero; si el tráfico crece, guardarlo en la base de datos o Redis
MAX_FALLOS = 5
MAX_FALLOS_CORREO = 50
VENTANA_FALLOS = 15 * 60
# Clave (correo, ip), o (correo, "*") para el total del correo. Las comprobaciones
# de la contraseña actual en /users/me usan (id del usuario, "*")
_fallos: defaultdict[tuple[str, str], list[float]] = defaultdict(list)
# La ruta es síncrona y corre en un pool de hilos: sin este cerrojo, decenas de
# intentos en paralelo pasan la comprobación antes de que se apunte ninguno
_fallos_lock = threading.Lock()

# Contra el abuso de "¿Olvidaste tu contraseña?": como mucho MAX_ENVIOS_CORREO
# correos por dirección y MAX_ENVIOS_TOTAL en total cada VENTANA_ENVIOS, para no
# inundar un buzón ni gastar el cupo diario del proveedor de correo.
# shortcut: en memoria y por proceso, igual que _fallos: con N réplicas o
# workers los topes se multiplican por N. Hoy hay una réplica que escala a cero;
# si crecen, guardar los envíos en la base de datos
MAX_ENVIOS_CORREO = 3
# Por IP, antes del total: así un solo cliente no gasta el cupo de todos
MAX_ENVIOS_IP = 5
MAX_ENVIOS_TOTAL = 10
VENTANA_ENVIOS = 60 * 60
_envios: defaultdict[str, list[float]] = defaultdict(list)
_envios_lock = threading.Lock()
logger = logging.getLogger(__name__)


def ip_cliente(request: Request) -> str:
    """IP del visitante.

    Cloudflare la pone en CF-Connecting-IP y pisa la que mande el cliente. Quien
    llega sin pasar por Cloudflare (en desarrollo) podría falsificarla: por eso
    MAX_FALLOS_CORREO acota el total por correo.
    """
    socket = request.client.host if request.client else ""
    return request.headers.get("cf-connecting-ip") or socket


def apuntar_intento(topes: dict[tuple[str, str], int]) -> bool:
    """Apunta un intento en cada clave; False si alguna ya llegó a su tope.

    Se apunta antes de comprobar la contraseña, así un intento cuenta aunque
    siga en curso; una contraseña correcta borra las entradas (borrar_intentos).
    """
    ahora = time.monotonic()
    with _fallos_lock:
        recientes = {
            clave: [t for t in _fallos[clave] if ahora - t < VENTANA_FALLOS]
            for clave in topes
        }
        _fallos.update(recientes)
        if any(len(recientes[clave]) >= tope for clave, tope in topes.items()):
            return False
        # Tope de memoria si alguien prueba miles de correos distintos: solo se
        # borra lo caducado, para que inundar con correos no desbloquee a nadie.
        # Lo que queda está acotado por lo que tarda cada hash de contraseña
        if len(_fallos) > 10_000:
            for clave in [
                c
                for c, ts in _fallos.items()
                if all(ahora - t >= VENTANA_FALLOS for t in ts)
            ]:
                del _fallos[clave]
        for clave, marcas in recientes.items():
            _fallos[clave] = [*marcas, ahora]
        return True


def borrar_intentos(dueno: str) -> None:
    """Olvida los intentos de un correo o usuario, desde cualquier IP."""
    with _fallos_lock:
        for clave in [c for c in _fallos if c[0] == dueno]:
            del _fallos[clave]


def _cabe_envio(correo: str, ip: str) -> bool:
    """Apunta un envío de recuperación si cabe en los límites."""
    ahora = time.monotonic()
    # Un correo no lleva "ip:" delante (tiene @), así que las claves no chocan
    topes = {
        correo: MAX_ENVIOS_CORREO,
        f"ip:{ip}": MAX_ENVIOS_IP,
        "*": MAX_ENVIOS_TOTAL,
    }
    with _envios_lock:
        for clave in topes:
            _envios[clave] = [t for t in _envios[clave] if ahora - t < VENTANA_ENVIOS]
        if any(len(_envios[clave]) >= tope for clave, tope in topes.items()):
            logger.warning("Recuperación de contraseña limitada: no se envía el correo")
            return False
        for clave in topes:
            _envios[clave].append(ahora)
        return True


@router.post("/login/access-token")
def login_access_token(
    request: Request,
    session: SessionDep,
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
) -> Token:
    """
    OAuth2 compatible token login, get an access token for future requests
    """
    correo = form_data.username.strip().lower()
    topes = {
        (correo, ip_cliente(request)): MAX_FALLOS,
        (correo, "*"): MAX_FALLOS_CORREO,
    }
    if not apuntar_intento(topes):
        raise HTTPException(
            status_code=429,
            detail="Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo",
        )
    user = crud.authenticate(
        session=session, email=form_data.username, password=form_data.password
    )
    if not user:
        raise HTTPException(status_code=400, detail="Correo o contraseña incorrectos")
    borrar_intentos(correo)
    if not user.is_active:
        raise HTTPException(status_code=400, detail="Usuario inactivo")
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    return Token(
        access_token=security.create_access_token(
            user.id,
            security.clave_de(user.hashed_password, user.version_sesion),
            expires_delta=access_token_expires,
        )
    )


@router.post("/logout", response_model=Message)
def logout(session: SessionDep, current_user: CurrentUser) -> Message:
    """
    Cierra la sesión en el servidor: el token deja de valer, en este y en los
    demás dispositivos del usuario
    """
    current_user.version_sesion += 1
    session.add(current_user)
    session.commit()
    return Message(message="Sesión cerrada")


@router.post("/login/test-token", response_model=UserPublic)
def test_token(current_user: CurrentUser) -> Any:
    """
    Test access token
    """
    return current_user


def _enviar_recuperacion(user: User, email: str) -> None:
    email_data = generate_reset_password_email(
        email_to=user.email, email=email, token=generate_password_reset_token(user=user)
    )
    send_email(
        email_to=user.email,
        subject=email_data.subject,
        html_content=email_data.html_content,
    )


@router.post("/password-recovery/{email}")
def recover_password(
    email: str, request: Request, session: SessionDep, background_tasks: BackgroundTasks
) -> Message:
    """
    Password Recovery
    """
    # Sin SMTP, send_email fallaría con un 500. Se comprueba antes de buscar al
    # usuario para que la respuesta no revele si el correo existe.
    if not settings.emails_enabled:
        raise HTTPException(
            status_code=503,
            detail="El envío de correos no está configurado. Pide a la administración que cambie tu contraseña",
        )
    user = crud.get_user_by_email(session=session, email=email)

    # Always return the same response to prevent email enumeration attacks
    # Only send email if user actually exists. Al pasar el límite tampoco se
    # avisa: un 429 solo para correos existentes revelaría cuáles lo son
    if user and _cabe_envio(user.email.lower(), ip_cliente(request)):
        # Después de responder, también el token y la plantilla: si la respuesta
        # esperara a algo que solo se hace para correos existentes, su duración
        # revelaría cuáles lo son
        background_tasks.add_task(_enviar_recuperacion, user=user, email=email)
    return Message(
        message="Si ese correo está registrado, enviamos un enlace para recuperar la contraseña"
    )


@router.post("/reset-password/")
def reset_password(session: SessionDep, body: NewPassword) -> Message:
    """
    Reset password
    """
    # Un usuario que no existe da el mismo error que un enlace inválido o ya usado
    user = verify_password_reset_token(session=session, token=body.token)
    if not user:
        raise HTTPException(
            status_code=400, detail="El enlace no es válido o ya venció"
        )
    if not user.is_active:
        raise HTTPException(status_code=400, detail="Usuario inactivo")
    user_in_update = UserUpdate(password=body.new_password)
    crud.update_user(
        session=session,
        db_user=user,
        user_in=user_in_update,
    )
    # Quien recupera la contraseña demuestra que el correo es suyo: se le quita
    # el bloqueo, aunque lo haya causado otro
    borrar_intentos(user.email.lower())
    return Message(message="Contraseña actualizada")
