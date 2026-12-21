# Rutas de /api/v1/categorias: listar, crear, renombrar y borrar categorías.

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import col, func, select

from app.api.deps import (
    Limit,
    SessionDep,
    Skip,
    get_current_active_superuser,
    get_current_user,
)
from app.models import (
    Categoria,
    CategoriaCreate,
    CategoriaPublic,
    CategoriasPublic,
    CategoriaUpdate,
    Message,
)

# Todas las rutas exigen sesión iniciada. Crear, editar y borrar exigen además
# superusuario, con la dependencia que lleva cada una.
router = APIRouter(
    prefix="/categorias",
    tags=["categorias"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/", response_model=CategoriasPublic)
def read_categorias(session: SessionDep, skip: Skip = 0, limit: Limit = 100) -> Any:
    """
    Lista las categorías, ordenadas por nombre.
    """
    statement = (
        select(Categoria).order_by(col(Categoria.nombre)).offset(skip).limit(limit)
    )
    categorias = session.exec(statement).all()
    count = (
        skip + len(categorias)
        if len(categorias) < limit and (skip == 0 or categorias)
        else session.exec(select(func.count()).select_from(Categoria)).one()
    )
    return CategoriasPublic(
        data=[CategoriaPublic.model_validate(c) for c in categorias], count=count
    )


@router.post(
    "/",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=CategoriaPublic,
)
def create_categoria(*, session: SessionDep, categoria_in: CategoriaCreate) -> Any:
    """
    Crea una categoría.
    """
    categoria = Categoria.model_validate(categoria_in)
    session.add(categoria)
    session.commit()
    session.refresh(categoria)
    return categoria


@router.patch(
    "/{id}",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=CategoriaPublic,
)
def update_categoria(
    *, session: SessionDep, id: uuid.UUID, categoria_in: CategoriaUpdate
) -> Any:
    """
    Renombra una categoría.
    """
    categoria = session.get(Categoria, id)
    if not categoria:
        raise HTTPException(status_code=404, detail="Categoría no encontrada")
    datos = categoria_in.model_dump(exclude_unset=True)
    # Igual que en productos: nombre es NOT NULL, un null es error del cliente
    if None in datos.values():
        raise HTTPException(status_code=422, detail="Los campos no pueden ser nulos")
    categoria.sqlmodel_update(datos)
    session.add(categoria)
    session.commit()
    session.refresh(categoria)
    return categoria


@router.delete("/{id}", dependencies=[Depends(get_current_active_superuser)])
def delete_categoria(session: SessionDep, id: uuid.UUID) -> Message:
    """
    Borra una categoría. RN-08: responde 409 mientras tenga productos.
    """
    categoria = session.get(Categoria, id)
    if not categoria:
        raise HTTPException(status_code=404, detail="Categoría no encontrada")
    session.delete(categoria)
    # Si tiene productos, el RESTRICT hace fallar el commit y
    # main.integrity_error_handler responde 409
    session.commit()
    return Message(message="Categoría eliminada")
