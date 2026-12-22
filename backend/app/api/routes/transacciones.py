# Rutas de /api/v1/transacciones: registrar entradas y salidas y ver el historial.
# No hay rutas para editar ni borrar movimientos (RN-06).

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime
from sqlmodel import col, func, select

from app import crud
from app.api.deps import CurrentUser, Limit, SessionDep, Skip, get_current_user
from app.models import (
    MotivoSalida,
    Producto,
    TipoTransaccion,
    Transaccion,
    TransaccionCreate,
    TransaccionesPublic,
    TransaccionPublic,
    User,
)

# Sin dependencia común: GET la declara aparte y POST recibe current_user, que ya
# exige sesión iniciada
router = APIRouter(prefix="/transacciones", tags=["transacciones"])


@router.get(
    "/", dependencies=[Depends(get_current_user)], response_model=TransaccionesPublic
)
def read_transacciones(
    session: SessionDep,
    producto_id: uuid.UUID | None = None,
    tipo: TipoTransaccion | None = None,
    desde: AwareDatetime | None = None,
    hasta: AwareDatetime | None = None,
    skip: Skip = 0,
    limit: Limit = 100,
) -> Any:
    """
    Lista las transacciones, la más reciente primero. Se pueden filtrar por
    producto, por tipo y por fecha, en [desde, hasta).
    """
    filtros: list[Any] = []
    if producto_id:
        filtros.append(col(Transaccion.producto_id) == producto_id)
    if tipo is not None:
        filtros.append(col(Transaccion.tipo) == tipo)
    if desde is not None:
        filtros.append(col(Transaccion.fecha) >= desde)
    if hasta is not None:
        filtros.append(col(Transaccion.fecha) < hasta)

    filas = session.exec(
        select(Transaccion, User)
        .join(User)
        .where(*filtros)
        .order_by(col(Transaccion.fecha).desc())
        .offset(skip)
        .limit(limit)
    ).all()
    # Como en los otros listados. No usar count(*) OVER(): recorre y ordena todo
    # el historial en cada página en vez de leer las 100 últimas por el índice
    count = (
        skip + len(filas)
        if len(filas) < limit and (skip == 0 or filas)
        else session.exec(
            select(func.count()).select_from(Transaccion).where(*filtros)
        ).one()
    )
    return TransaccionesPublic(
        data=[
            TransaccionPublic.model_validate(t, update={"usuario": u.autor})
            for t, u in filas
        ],
        count=count,
    )


@router.post("/", response_model=TransaccionPublic)
def create_transaccion(
    *, session: SessionDep, current_user: CurrentUser, transaccion_in: TransaccionCreate
) -> Any:
    """
    Registra una entrada o una salida. El stock se recalcula y las alertas se
    actualizan. Una entrada con costo_unitario actualiza los precios del producto.
    """
    producto = session.get(Producto, transaccion_in.producto_id)
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    if producto.eliminado_en:
        raise HTTPException(
            status_code=400,
            detail="El producto está eliminado. Restáuralo para registrar movimientos",
        )
    # CU-10: solo el superusuario registra ajustes. Se comprueba aquí y no con una
    # dependencia porque depende de un campo del cuerpo de la petición
    if transaccion_in.es_ajuste and not current_user.is_superuser:
        raise HTTPException(
            status_code=403, detail="Solo la administración puede registrar ajustes"
        )
    # Fecha de vencimiento: la exige una entrada de un producto con
    # alerta_caducidad, salvo que sea un ajuste (corrige un conteo, no es un lote
    # nuevo). Una salida o un ajuste nunca la lleva.
    es_entrada = transaccion_in.tipo == TipoTransaccion.entrada
    if (
        es_entrada
        and producto.alerta_caducidad
        and not transaccion_in.es_ajuste
        and transaccion_in.fecha_vencimiento is None
    ):
        raise HTTPException(
            status_code=400, detail="Indica la fecha de vencimiento del lote"
        )
    if not es_entrada and transaccion_in.fecha_vencimiento is not None:
        raise HTTPException(
            status_code=400, detail="Las salidas no llevan fecha de vencimiento"
        )
    if transaccion_in.es_ajuste and transaccion_in.fecha_vencimiento is not None:
        raise HTTPException(
            status_code=400, detail="Los ajustes no llevan fecha de vencimiento"
        )
    if transaccion_in.costo_unitario is not None and (
        not es_entrada or transaccion_in.es_ajuste
    ):
        raise HTTPException(
            status_code=400, detail="Solo una entrada que no es ajuste lleva costo"
        )
    if transaccion_in.motivo == MotivoSalida.merma and (
        es_entrada or transaccion_in.es_ajuste
    ):
        raise HTTPException(
            status_code=400, detail="Solo una salida que no es ajuste puede ser merma"
        )
    # El control de stock y el bloqueo contra salidas simultáneas están en crud
    try:
        transaccion = crud.registrar_transaccion(
            session=session,
            producto=producto,
            transaccion_in=transaccion_in,
            usuario_id=current_user.id,
        )
    except crud.StockInsuficiente as e:
        raise HTTPException(
            status_code=400,
            detail=f"Stock insuficiente: hay {e.disponible} {producto.unidad}",
        )
    return TransaccionPublic.model_validate(
        transaccion, update={"usuario": current_user.autor}
    )
