# Rutas de /api/v1/alertas: las alertas de stock mínimo y de caducidad que muestra
# el dashboard.

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import col, func, select

from app import crud
from app.api.deps import CurrentUser, Limit, SessionDep, Skip, get_current_user
from app.models import (
    Alerta,
    AlertaPublic,
    AlertasPublic,
    BajaLote,
    EstadoAlerta,
    MotivoSalida,
    Producto,
    TipoAlerta,
    TipoTransaccion,
    Transaccion,
    TransaccionCreate,
    TransaccionPublic,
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
    # Revisa las fechas de vencimiento una vez al día antes de listar. Así el
    # dashboard está al día sin una tarea programada ni un COMMIT en cada lectura
    crud.sincronizar_caducidad_diaria(session=session)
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
    statement = (
        statement.order_by(col(Alerta.fecha_generacion).desc())
        .offset(skip)
        .limit(limit)
    )
    filas = session.exec(statement).all()
    # Si la página no llenó el límite (p. ej. limit=1000 en el dashboard), ya
    # sabemos el total exacto sin otra consulta ni función ventana sobre restante
    count = (
        skip + len(filas)
        if len(filas) < limit and (skip == 0 or filas)
        else session.exec(count_statement).one()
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
        for a, vence, cantidad, queda in filas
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


@router.post("/{id}/dar-de-baja", response_model=TransaccionPublic)
def dar_de_baja(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, baja: BajaLote
) -> Any:
    """
    Bota un lote con alerta de caducidad: registra una salida con motivo merma y
    cierra la alerta, las dos cosas o ninguna.
    """
    alerta = session.get(Alerta, id)
    if not alerta:
        raise HTTPException(status_code=404, detail="Alerta no encontrada")
    if alerta.tipo != TipoAlerta.caducidad or alerta.estado != EstadoAlerta.activa:
        raise HTTPException(
            status_code=400,
            detail="Solo se da de baja un lote con alerta de caducidad activa",
        )
    producto = session.get(Producto, alerta.producto_id)
    assert producto  # la alerta se borra con su producto (CASCADE)
    # Se cierra a mano porque la salida gasta el lote más viejo, que puede no ser
    # este. Va en la misma transacción que la salida: si falta stock,
    # registrar_transaccion hace rollback y la alerta sigue activa
    alerta.estado = EstadoAlerta.cerrada
    alerta.fecha_cierre = get_datetime_utc()
    session.add(alerta)
    try:
        transaccion = crud.registrar_transaccion(
            session=session,
            producto=producto,
            transaccion_in=TransaccionCreate(
                tipo=TipoTransaccion.salida,
                cantidad=baja.cantidad,
                motivo=MotivoSalida.merma,
                nota="Dado de baja por caducidad",
                producto_id=producto.id,
            ),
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
