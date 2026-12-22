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
    TipoTransaccion,
    Transaccion,
    get_datetime_utc,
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
    Lista los productos con su stock actual, también los eliminados (con
    eliminado_en), porque los historiales muestran sus nombres. Quien muestra el
    catálogo los filtra.
    """
    # Una sola consulta cuando el catálogo cabe en la página (el frontend pide
    # limit=1000): se ahorra SELECT count(*) sin añadir una función ventana
    stock = crud.stock_por_producto()
    statement = (
        select(Producto, func.coalesce(stock.c.stock, 0))
        .outerjoin(stock, col(Producto.id) == stock.c.producto_id)
        .order_by(col(Producto.nombre))
        .offset(skip)
        .limit(limit)
    )
    filas = session.exec(statement).all()
    count = (
        skip + len(filas)
        if len(filas) < limit and (skip == 0 or filas)
        else session.exec(select(func.count()).select_from(Producto)).one()
    )
    data = [
        ProductoPublic.model_validate(producto, update={"stock": s})
        for producto, s in filas
    ]
    return ProductosPublic(data=data, count=count)


@router.post(
    "/carga-inicial",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=CargaInicialResumen,
    # Margen para las cabeceras del multipart. Solo para un superusuario: sin
    # su token, main.limitar_carga_inicial corta antes con el tope general
    max_body_size=MAX_PLANTILLA + 64 * 1024,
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
    # El nombre es único también frente a los eliminados: en vez del 409
    # genérico, decir cómo recuperarlo
    eliminado = session.exec(
        select(Producto).where(
            Producto.nombre == producto_in.nombre,
            col(Producto.eliminado_en).is_not(None),
        )
    ).first()
    if eliminado:
        raise HTTPException(
            status_code=409,
            detail=f"Ya existe un producto eliminado llamado {eliminado.nombre}. "
            "Restáuralo desde Productos > Eliminados",
        )
    producto = Producto.model_validate(
        producto_in, update={"precio_promedio": producto_in.precio_unitario}
    )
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
    # Sin precio no hay promedio, y el primer precio es también el promedio
    if not producto.precio_unitario or not producto.precio_promedio:
        producto.precio_promedio = producto.precio_unitario
    session.add(producto)
    # Cambiar el stock_minimo o alerta_caducidad puede abrir o cerrar alertas sin
    # ningún movimiento
    crud.sincronizar_alerta_stock(session=session, producto=producto)
    crud.sincronizar_alertas_caducidad(session=session, producto_id=producto.id)
    session.commit()
    session.refresh(producto)
    return _publico(session, producto)


@router.delete("/{id}", dependencies=[Depends(get_current_active_superuser)])
def delete_producto(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID
) -> Message:
    """
    Elimina un producto. Sin movimientos se borra. Con movimientos (RN-07: no se
    pueden borrar, RN-06) se marca como eliminado y, si le queda stock, se
    registra un ajuste de salida que lo deja en 0, para que el inventario cuadre.
    Su historial y los informes no cambian. Se deshace con /restaurar.
    """
    producto = session.get(Producto, id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    if producto.eliminado_en:
        raise HTTPException(status_code=400, detail="El producto ya está eliminado")
    # RNF-010: bloquea el producto como un movimiento, así una salida simultánea
    # no cambia el stock entre leerlo y registrar el ajuste
    session.refresh(producto, with_for_update=True)
    tiene_movimientos = session.exec(
        select(Transaccion.id).where(Transaccion.producto_id == id).limit(1)
    ).first()
    if not tiene_movimientos:
        session.delete(producto)
        session.commit()
        return Message(message="Producto eliminado")
    stock = crud.get_stock(session=session, producto_id=id)
    if stock > 0:
        session.add(
            Transaccion(
                tipo=TipoTransaccion.salida,
                cantidad=stock,
                es_ajuste=True,
                nota="Producto eliminado",
                producto_id=id,
                usuario_id=current_user.id,
            )
        )
        session.flush()
    producto.eliminado_en = get_datetime_utc()
    session.add(producto)
    # Con stock 0 ningún lote tiene restante: se cierran sus alertas de caducidad
    crud.sincronizar_alerta_stock(session=session, producto=producto)
    crud.sincronizar_alertas_caducidad(session=session, producto_id=id)
    session.commit()
    ajuste = (
        f" Se registró un ajuste de salida de {stock} {producto.unidad}."
        if stock > 0
        else ""
    )
    return Message(
        message=f"Producto eliminado. Su historial se conserva en informes.{ajuste}"
    )


@router.post(
    "/{id}/restaurar",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=ProductoPublic,
)
def restaurar_producto(session: SessionDep, id: uuid.UUID) -> Any:
    """
    Vuelve a poner en el catálogo un producto eliminado. Vuelve con stock 0 (el
    ajuste al eliminarlo se queda en el historial), así que puede abrir su
    alerta de stock mínimo.
    """
    producto = session.get(Producto, id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    producto.eliminado_en = None
    session.add(producto)
    crud.sincronizar_alerta_stock(session=session, producto=producto)
    session.commit()
    session.refresh(producto)
    return _publico(session, producto)
