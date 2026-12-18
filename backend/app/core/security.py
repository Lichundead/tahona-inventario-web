import threading
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from pwdlib.hashers.bcrypt import BcryptHasher

from app.core.config import settings

password_hash = PasswordHash(
    (
        Argon2Hasher(),
        BcryptHasher(),
    )
)


# Cada hash Argon2 ocupa 64 MiB mientras dura (m=65536). Sin tope, ~8 logins
# fallidos a la vez pasan de los 500 MiB de la réplica y la plataforma la mata.
# shortcut: los demás esperan en su hilo, así que una avalancha de logins frena
# también las otras rutas (no tumba la réplica); si pasa, limitar en Cloudflare
_hashes = threading.BoundedSemaphore(2)

ALGORITHM = "HS256"


def clave_de(hashed_password: str, version_sesion: int) -> str:
    """Clave para firmar los tokens de un usuario. Lleva el hash de su
    contraseña y su versión de sesión: al cambiar la contraseña, cerrar sesión
    o desactivar al usuario, los tokens de sesión y los enlaces de recuperación
    que ya tenía dejan de valer, también si después se reactiva."""
    return f"{settings.SECRET_KEY}{hashed_password}:{version_sesion}"


def create_access_token(
    subject: str | Any, clave: str, expires_delta: timedelta
) -> str:
    """Token de sesión firmado con clave, que sale de clave_de."""
    expire = datetime.now(UTC) + expires_delta
    to_encode = {"exp": expire, "sub": str(subject)}
    encoded_jwt = jwt.encode(to_encode, clave, algorithm=ALGORITHM)
    return encoded_jwt


def verify_password(
    plain_password: str, hashed_password: str
) -> tuple[bool, str | None]:
    with _hashes:
        return password_hash.verify_and_update(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    with _hashes:
        return password_hash.hash(password)
