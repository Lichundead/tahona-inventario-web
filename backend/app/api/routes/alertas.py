# Rutas de /api/v1/alertas: las alertas de stock mínimo y de caducidad que muestra
# el dashboard.

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import col, func, select

from app import crud
from app.api.deps import Limit, SessionDep, Skip, get_current_user
from app.models import (
    Alerta,
    AlertaPublic,
    AlertasPublic,
    EstadoAlerta,
    TipoAlerta,
    Transaccion,
    get_datetime_utc,
)

router = APIRouter(
    prefix="/alertas",
    tags=["alertas"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/", response_model=AlertasPublic)
def read_alertas(
    session: SessionDep,
    estado: EstadoAlerta | None = EstadoAlerta.activa,
    skip: Skip = 0,
    limit: Limit = 100,
) -> Any:
    """
    Lista las alertas, por defecto solo las activas. Con estado vacío devuelve
    todas.
    """
    # Revisa las fechas de vencimiento antes de listar. Así el dashboard está al
    # día sin una tarea programada que corra cada noche
    crud.sincronizar_alertas_caducidad(session=session)
    session.commit()
    count_statement = select(func.count()).select_from(Alerta)
    restante = crud.restante_por_lote()
    # outerjoin: las alertas de stock mínimo no tienen lote
    statement = (
        select(
            Alerta,
            col(Transaccion.fecha_vencimiento),
            col(Transaccion.cantidad),
            restante.c.restante,
        )
        .outerjoin(Transaccion, col(Transaccion.id) == Alerta.transaccion_id)
        .outerjoin(restante, restante.c.transaccion_id == Alerta.transaccion_id)
    )
    if estado:
        count_statement = count_statement.where(Alerta.estado == estado)
        statement = statement.where(Alerta.estado == estado)
    count = session.exec(count_statement).one()
    statement = (
        statement.order_by(col(Alerta.fecha_generacion).desc())
        .offset(skip)
        .limit(limit)
    )
    data = [
        AlertaPublic.model_validate(
            a,
            update={
                "fecha_vencimiento": vence,
                "lote_cantidad": cantidad,
                "lote_restante": queda,
            },
        )
        for a, vence, cantidad, queda in session.exec(statement).all()
    ]
    return AlertasPublic(data=data, count=count)


@router.post("/{id}/cerrar", response_model=AlertaPublic)
def cerrar_alerta(session: SessionDep, id: uuid.UUID) -> Any:
    """
    Descarta una alerta de caducidad. Las de stock mínimo se cierran solas
    cuando el stock se recupera.
    """
    alerta = session.get(Alerta, id)
    if not alerta:
        raise HTTPException(status_code=404, detail="Alerta no encontrada")
    if alerta.tipo != TipoAlerta.caducidad:
        # Una alerta de stock cerrada a mano volvería a abrirse con el siguiente
        # movimiento mientras el stock siga bajo
        raise HTTPException(
            status_code=400,
            detail="Las alertas de stock mínimo se cierran solas al reponer el stock",
        )
    if alerta.estado == EstadoAlerta.activa:
        alerta.estado = EstadoAlerta.cerrada
        alerta.fecha_cierre = get_datetime_utc()
        session.add(alerta)
        session.commit()
        session.refresh(alerta)
    return alerta
