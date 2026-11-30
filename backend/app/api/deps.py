# Dependencias de FastAPI que comparten las rutas: la sesión de base de datos y
# el usuario que hace la petición. Una ruta las pide como parámetro (SessionDep,
# CurrentUser) o en dependencies=[...], y FastAPI las resuelve antes de llamarla.

from collections.abc import Generator
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError
from sqlmodel import Session

from app.core import security
from app.core.config import settings
from app.core.db import engine
from app.models import TokenPayload, User

reusable_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token"
)


# Una sesión de base de datos por petición; se cierra al terminar la respuesta
def get_db() -> Generator[Session]:
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_db)]
TokenDep = Annotated[str, Depends(reusable_oauth2)]

# Paginación de los listados. Postgres rechaza un OFFSET o LIMIT negativo con un
# 500; así responde 422. El frontend pide hasta 1000 para los selectores
Skip = Annotated[int, Query(ge=0)]
Limit = Annotated[int, Query(ge=1, le=1000)]


# Lee el token JWT de la cabecera Authorization, comprueba su firma con SECRET_KEY
# y carga el usuario cuyo id va en el campo sub. Rechaza tokens inválidos o
# caducados y usuarios desactivados. Todas las rutas de inventario la usan.
# Todos esos casos responden 401: el frontend cierra la sesión solo con 401, y
# 403 queda para "tienes sesión pero no permiso".
def get_current_user(session: SessionDep, token: TokenDep) -> User:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except InvalidTokenError, ValidationError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No se pudieron validar las credenciales",
        )
    user = session.get(User, token_data.sub)
    if not user:
        raise HTTPException(status_code=401, detail="Usuario no encontrado")
    if not user.is_active:
        raise HTTPException(status_code=401, detail="Usuario inactivo")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


# Para las rutas de administración: gestionar el catálogo y los usuarios
def get_current_active_superuser(current_user: CurrentUser) -> User:
    if not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="No tienes permisos suficientes")
    return current_user
