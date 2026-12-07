# Rutas de /api/v1/productos: el catálogo con el stock calculado de cada producto.

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from sqlmodel import Session, col, func, select

from app import carga_inicial, crud
from app.api.deps import (
    CurrentUser,
    Limit,
    SessionDep,
    Skip,
    get_current_active_superuser,
    get_current_user,
)
from app.models import (
    CargaInicialResumen,
    Categoria,
    Message,
    Producto,
    ProductoCreate,
    ProductoPublic,
    ProductosPublic,
    ProductoUpdate,
)

# Todas las rutas exigen sesión iniciada. Crear, editar y borrar exigen además
# superusuario, con la dependencia que lleva cada una.
router = APIRouter(
    prefix="/productos",
    tags=["productos"],
    dependencies=[Depends(get_current_user)],
)


# La plantilla vacía pesa ~150 KB
MAX_PLANTILLA = 5 * 1024 * 1024


# Convierte un Producto de la base de datos en la respuesta de la API, con su stock
def _publico(session: Session, producto: Producto) -> ProductoPublic:
    stock = crud.get_stock(session=session, producto_id=producto.id)
    return ProductoPublic.model_validate(producto, update={"stock": stock})


# Da un 404 claro si la categoría no existe, en vez del 409 genérico que daría la
# clave foránea al hacer commit
def _check_categoria(session: Session, categoria_id: uuid.UUID | None) -> None:
    if categoria_id and not session.get(Categoria, categoria_id):
        raise HTTPException(status_code=404, detail="Categoría no encontrada")


@router.get("/", response_model=ProductosPublic)
def read_productos(session: SessionDep, skip: Skip = 0, limit: Limit = 100) -> Any:
    """
    Lista los productos con su stock actual.
    """
    count = session.exec(select(func.count()).select_from(Producto)).one()
    # Una sola consulta: los productos unidos a la subconsulta de stock. Con
    # outerjoin y coalesce, un producto sin movimientos sale con stock 0
    stock = crud.stock_por_producto()
    statement = (
        select(Producto, func.coalesce(stock.c.stock, 0))
        .outerjoin(stock, col(Producto.id) == stock.c.producto_id)
        .order_by(col(Producto.nombre))
        .offset(skip)
        .limit(limit)
    )
    data = [
        ProductoPublic.model_validate(producto, update={"stock": s})
        for producto, s in session.exec(statement).all()
    ]
    return ProductosPublic(data=data, count=count)


@router.post(
    "/carga-inicial",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=CargaInicialResumen,
)
def cargar_plantilla(
    session: SessionDep,
    current_user: CurrentUser,
    archivo: UploadFile,
    confirmar: bool = False,
) -> Any:
    """
    Carga productos y su stock inicial desde la plantilla de Excel. Con
    confirmar=false solo revisa el archivo; con confirmar=true lo guarda, todo o
    nada, si no hay errores.
    """
    contenido = archivo.file.read(MAX_PLANTILLA + 1)
    if len(contenido) > MAX_PLANTILLA:
        raise HTTPException(status_code=413, detail="El archivo pasa de 5 MB")
    return carga_inicial.cargar(
        session=session,
        contenido=contenido,
        usuario_id=current_user.id,
        confirmar=confirmar,
    )


@router.get("/{id}", response_model=ProductoPublic)
def read_producto(session: SessionDep, id: uuid.UUID) -> Any:
    """
    Devuelve un producto por su id.
    """
    producto = session.get(Producto, id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return _publico(session, producto)


@router.post(
    "/",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=ProductoPublic,
)
def create_producto(*, session: SessionDep, producto_in: ProductoCreate) -> Any:
    """
    Crea un producto.
    """
    _check_categoria(session, producto_in.categoria_id)
    producto = Producto.model_validate(producto_in)
    session.add(producto)
    # Un producto nuevo empieza con stock 0, así que un stock_minimo > 0 abre su
    # alerta enseguida
    crud.sincronizar_alerta_stock(session=session, producto=producto)
    session.commit()
    session.refresh(producto)
    return _publico(session, producto)


@router.patch(
    "/{id}",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=ProductoPublic,
)
def update_producto(
    *, session: SessionDep, id: uuid.UUID, producto_in: ProductoUpdate
) -> Any:
    """
    Edita un producto.
    """
    producto = session.get(Producto, id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    datos = producto_in.model_dump(exclude_unset=True)
    # Todas las columnas de producto son NOT NULL: un null explícito es un error
    # del cliente, no un 409 de la base de datos
    if None in datos.values():
        raise HTTPException(status_code=422, detail="Los campos no pueden ser nulos")
    _check_categoria(session, producto_in.categoria_id)
    producto.sqlmodel_update(datos)
    session.add(producto)
    # Cambiar el stock_minimo o alerta_caducidad puede abrir o cerrar alertas sin
    # ningún movimiento
    crud.sincronizar_alerta_stock(session=session, producto=producto)
    crud.sincronizar_alertas_caducidad(session=session, producto_id=producto.id)
    session.commit()
    session.refresh(producto)
    return _publico(session, producto)


@router.delete("/{id}", dependencies=[Depends(get_current_active_superuser)])
def delete_producto(session: SessionDep, id: uuid.UUID) -> Message:
    """
    Borra un producto. RN-07: responde 409 si ya tiene transacciones.
    """
    producto = session.get(Producto, id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    session.delete(producto)
    # Si tiene movimientos, el RESTRICT hace fallar el commit y
    # main.integrity_error_handler responde 409
    session.commit()
    return Message(message="Producto eliminado")
