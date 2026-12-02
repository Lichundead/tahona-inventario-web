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


ALGORITHM = "HS256"


def clave_de(hashed_password: str) -> str:
    """Clave para firmar los tokens de un usuario. Lleva el hash de su
    contraseña: al cambiarla, los tokens de sesión y los enlaces de
    recuperación que ya tenía dejan de valer."""
    return settings.SECRET_KEY + hashed_password


def create_access_token(
    subject: str | Any, hashed_password: str, expires_delta: timedelta
) -> str:
    expire = datetime.now(UTC) + expires_delta
    to_encode = {"exp": expire, "sub": str(subject)}
    encoded_jwt = jwt.encode(to_encode, clave_de(hashed_password), algorithm=ALGORITHM)
    return encoded_jwt


def verify_password(
    plain_password: str, hashed_password: str
) -> tuple[bool, str | None]:
    return password_hash.verify_and_update(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return password_hash.hash(password)
