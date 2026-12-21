import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlmodel import col, func, select

from app import crud
from app.api.deps import (
    CurrentUser,
    Limit,
    SessionDep,
    Skip,
    get_current_active_superuser,
)
from app.api.routes.login import MAX_FALLOS, apuntar_intento, borrar_intentos
from app.core.config import settings
from app.core.security import get_password_hash, verify_password
from app.models import (
    Message,
    UpdatePassword,
    User,
    UserCreate,
    UserPublic,
    UsersPublic,
    UserUpdate,
    UserUpdateMe,
)
from app.utils import generate_new_account_email, send_email

router = APIRouter(prefix="/users", tags=["users"])


def _comprobar_contrasena_actual(user: User, password: str) -> None:
    """400 si la contraseña no es la del usuario; 429 tras MAX_FALLOS seguidos.

    Sin límite, quien encuentre una sesión abierta podría adivinar la contraseña
    a base de intentos.
    """
    dueno = str(user.id)
    if not apuntar_intento({(dueno, "*"): MAX_FALLOS}):
        raise HTTPException(
            status_code=429,
            detail="Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo",
        )
    verified, _ = verify_password(password, user.hashed_password)
    if not verified:
        raise HTTPException(status_code=400, detail="Contraseña incorrecta")
    borrar_intentos(dueno)


@router.get(
    "/",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=UsersPublic,
)
def read_users(session: SessionDep, skip: Skip = 0, limit: Limit = 100) -> Any:
    """
    Retrieve users.
    """

    statement = (
        select(User).order_by(col(User.created_at).desc()).offset(skip).limit(limit)
    )
    users = session.exec(statement).all()
    count = (
        skip + len(users)
        if len(users) < limit and (skip == 0 or users)
        else session.exec(select(func.count()).select_from(User)).one()
    )

    users_public = [UserPublic.model_validate(user) for user in users]
    return UsersPublic(data=users_public, count=count)


@router.post(
    "/", dependencies=[Depends(get_current_active_superuser)], response_model=UserPublic
)
def create_user(
    *, session: SessionDep, user_in: UserCreate, background_tasks: BackgroundTasks
) -> Any:
    """
    Create new user.
    """
    user = crud.get_user_by_email(session=session, email=user_in.email)
    if user:
        raise HTTPException(
            status_code=400,
            detail="Ya existe un usuario con este correo",
        )

    user = crud.create_user(session=session, user_create=user_in)
    if settings.emails_enabled and user_in.email:
        email_data = generate_new_account_email(
            email_to=user_in.email, username=user_in.email
        )
        # Después de responder, para no hacer esperar los segundos del SMTP
        background_tasks.add_task(
            send_email,
            email_to=user_in.email,
            subject=email_data.subject,
            html_content=email_data.html_content,
        )
    return user


@router.patch("/me", response_model=UserPublic)
def update_user_me(
    *, session: SessionDep, user_in: UserUpdateMe, current_user: CurrentUser
) -> Any:
    """
    Update own user.
    """
    # Con el correo se recupera la contraseña: si bastara la sesión, quien la
    # encuentre abierta cambiaría el correo y se quedaría con la cuenta. Va antes
    # del 409 para no revelar a esa persona qué correos existen
    if user_in.email and user_in.email.lower() != current_user.email.lower():
        _comprobar_contrasena_actual(current_user, user_in.current_password or "")
    if user_in.email:
        existing_user = crud.get_user_by_email(session=session, email=user_in.email)
        if existing_user and existing_user.id != current_user.id:
            raise HTTPException(
                status_code=409, detail="Ya existe un usuario con este correo"
            )
    user_data = user_in.model_dump(exclude_unset=True, exclude={"current_password"})
    current_user.sqlmodel_update(user_data)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return current_user


@router.patch("/me/password", response_model=Message)
def update_password_me(
    *, session: SessionDep, body: UpdatePassword, current_user: CurrentUser
) -> Any:
    """
    Update own password.
    """
    _comprobar_contrasena_actual(current_user, body.current_password)
    if body.current_password == body.new_password:
        raise HTTPException(
            status_code=400, detail="La nueva contraseña no puede ser igual a la actual"
        )
    hashed_password = get_password_hash(body.new_password)
    current_user.hashed_password = hashed_password
    session.add(current_user)
    session.commit()
    return Message(message="Contraseña actualizada")


@router.get("/me", response_model=UserPublic)
def read_user_me(current_user: CurrentUser) -> Any:
    """
    Get current user.
    """
    return current_user


@router.get("/{user_id}", response_model=UserPublic)
def read_user_by_id(
    user_id: uuid.UUID, session: SessionDep, current_user: CurrentUser
) -> Any:
    """
    Get a specific user by id.
    """
    user = session.get(User, user_id)
    if user == current_user:
        return user
    if not current_user.is_superuser:
        raise HTTPException(
            status_code=403,
            detail="No tienes permisos suficientes",
        )
    if user is None:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    return user


@router.patch(
    "/{user_id}",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=UserPublic,
)
def update_user(
    *,
    session: SessionDep,
    user_id: uuid.UUID,
    user_in: UserUpdate,
) -> Any:
    """
    Update a user.
    """

    db_user = session.get(User, user_id)
    if not db_user:
        raise HTTPException(
            status_code=404,
            detail="No existe un usuario con este id",
        )
    if user_in.email:
        existing_user = crud.get_user_by_email(session=session, email=user_in.email)
        if existing_user and existing_user.id != user_id:
            raise HTTPException(
                status_code=409, detail="Ya existe un usuario con este correo"
            )

    db_user = crud.update_user(session=session, db_user=db_user, user_in=user_in)
    return db_user


@router.delete("/{user_id}", dependencies=[Depends(get_current_active_superuser)])
def delete_user(
    session: SessionDep, current_user: CurrentUser, user_id: uuid.UUID
) -> Message:
    """
    Delete a user.
    """
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if user == current_user:
        raise HTTPException(
            status_code=403, detail="Un superusuario no puede eliminarse a sí mismo"
        )
    # RN-15: users with movements can't be deleted (FK RESTRICT -> 409); deactivate them
    session.delete(user)
    session.commit()
    return Message(message="Usuario eliminado")
