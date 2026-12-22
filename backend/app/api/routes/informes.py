from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime
from sqlalchemy import extract
from sqlmodel import case, col, func, or_, select

from app import crud
from app.api.deps import SessionDep, get_current_user
from app.models import (
    MotivoSalida,
    Producto,
    ResumenProducto,
    ResumenPublic,
    TipoTransaccion,
    Transaccion,
)

router = APIRouter(
    prefix="/informes",
    tags=["informes"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/resumen", response_model=ResumenPublic)
def read_resumen(
    session: SessionDep, desde: AwareDatetime, hasta: AwareDatetime
) -> Any:
    """
    Stock at `desde`, entradas, salidas and ajustes in [desde, hasta), and stock at
    `hasta`, for every producto. Entradas and salidas leave out the ajustes, which
    correct a count and come apart with their sign. Mermas are the part of the
    salidas that was thrown away.
    """
    if hasta <= desde:
        raise HTTPException(
            status_code=400, detail="La fecha final debe ser posterior a la inicial"
        )
    fecha = col(Transaccion.fecha)
    cantidad = col(Transaccion.cantidad)
    tipo = col(Transaccion.tipo)
    en_periodo = fecha >= desde
    ajuste = col(Transaccion.es_ajuste)

    def suma(condicion: Any, valor: Any) -> Any:
        return func.coalesce(func.sum(case((condicion, valor), else_=0)), 0)

    # SQLModel tipa select() hasta 4 columnas; con más funciona igual
    movimientos = (
        select(  # type: ignore[call-overload]  # ty: ignore[no-matching-overload]
            col(Transaccion.producto_id).label("producto_id"),
            suma(fecha < desde, crud._cantidad_con_signo()).label("inicial"),
            suma(
                en_periodo & ~ajuste & (tipo == TipoTransaccion.entrada), cantidad
            ).label("entradas"),
            suma(
                en_periodo & ~ajuste & (tipo == TipoTransaccion.salida), cantidad
            ).label("salidas"),
            suma(
                en_periodo & ~ajuste & (col(Transaccion.motivo) == MotivoSalida.merma),
                cantidad,
            ).label("mermas"),
            suma(en_periodo & ajuste, crud._cantidad_con_signo()).label("ajustes"),
            suma(en_periodo & ~ajuste, 1).label("movimientos"),
            suma(en_periodo & (tipo == TipoTransaccion.entrada), 1).label(
                "mov_entradas"
            ),
            suma(en_periodo & (tipo == TipoTransaccion.salida), 1).label("mov_salidas"),
        )
        .where(fecha < hasta)
        .group_by(col(Transaccion.producto_id))
        .subquery()
    )
    statement = (
        select(  # type: ignore[call-overload]  # ty: ignore[no-matching-overload]
            Producto,
            func.coalesce(movimientos.c.inicial, 0),
            func.coalesce(movimientos.c.entradas, 0),
            func.coalesce(movimientos.c.salidas, 0),
            func.coalesce(movimientos.c.mermas, 0),
            func.coalesce(movimientos.c.ajustes, 0),
            func.coalesce(movimientos.c.movimientos, 0),
            func.coalesce(movimientos.c.mov_entradas, 0),
            func.coalesce(movimientos.c.mov_salidas, 0),
        )
        .outerjoin(movimientos, col(Producto.id) == movimientos.c.producto_id)
        # Un producto eliminado sale en los periodos en que existía, no después
        .where(
            or_(
                col(Producto.eliminado_en).is_(None),
                col(Producto.eliminado_en) >= desde,
            )
        )
        .order_by(col(Producto.nombre))
    )
    filas = session.exec(statement).all()
    total_entradas = 0
    total_salidas = 0
    data: list[ResumenProducto] = []
    for (
        producto,
        inicial,
        entradas,
        salidas,
        mermas,
        ajustes,
        registrados,
        mov_entradas,
        mov_salidas,
    ) in filas:
        total_entradas += int(mov_entradas)
        total_salidas += int(mov_salidas)
        data.append(
            ResumenProducto(
                producto_id=producto.id,
                nombre=producto.nombre,
                unidad=producto.unidad,
                stock_inicial=inicial,
                entradas=entradas,
                salidas=salidas,
                mermas=mermas,
                ajustes=ajustes,
                stock_final=inicial + entradas - salidas + ajustes,
                stock_minimo=producto.stock_minimo,
                movimientos=registrados,
                precio_unitario=producto.precio_unitario,
                precio_promedio=producto.precio_promedio,
            )
        )
    return ResumenPublic(
        desde=desde,
        hasta=hasta,
        entradas=total_entradas,
        salidas=total_salidas,
        data=data,
    )


@router.get("/dias", response_model=dict[int, int])
def read_dias(session: SessionDep, desde: AwareDatetime, hasta: AwareDatetime) -> Any:
    """
    How many movements, ajustes included, each day of [desde, hasta) had. Day 0
    starts at `desde`, so the server needs no time zone. Empty days are left out.
    """
    # shortcut: días de 24 h; tras un cambio de hora, el resto del periodo se corre
    # una hora (en Colombia no hay). Si la app se usa en un país así, recibir la zona y agrupar por fecha
    fecha = col(Transaccion.fecha)
    dia = func.floor(extract("epoch", fecha - desde) / 86400).label("dia")
    filas = session.exec(
        select(dia, func.count())
        .where(fecha >= desde, fecha < hasta)
        # Por nombre: con la expresión, sus parámetros irían repetidos y Postgres
        # no la reconocería como la misma del SELECT
        .group_by("dia")
    ).all()
    return dict(filas)
