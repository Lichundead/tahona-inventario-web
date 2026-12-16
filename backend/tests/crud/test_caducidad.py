import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, col, select

from app import crud
from app.core.config import settings
from app.models import (
    Alerta,
    EstadoAlerta,
    Producto,
    TipoAlerta,
    TipoTransaccion,
    Transaccion,
    TransaccionCreate,
    get_datetime_utc,
)
from tests.utils.inventario import create_random_producto
from tests.utils.user import create_random_user

DIAS = settings.DIAS_AVISO_CADUCIDAD


def mover(
    db: Session,
    producto: Producto,
    tipo: TipoTransaccion,
    cantidad: int,
    vence_en_dias: int | None = None,
) -> None:
    vence = (
        crud.hoy() + timedelta(days=vence_en_dias)
        if vence_en_dias is not None
        else None
    )
    crud.registrar_transaccion(
        session=db,
        producto=producto,
        transaccion_in=TransaccionCreate(
            tipo=tipo,
            cantidad=cantidad,
            fecha_vencimiento=vence,
            producto_id=producto.id,
        ),
        usuario_id=create_random_user(db).id,
    )


def alertas_caducidad(db: Session, producto: Producto) -> list[Alerta]:
    db.expire_all()  # the API writes through its own session
    return list(
        db.exec(
            select(Alerta).where(
                Alerta.producto_id == producto.id,
                Alerta.tipo == TipoAlerta.caducidad,
            )
        ).all()
    )


def test_lote_por_vencer_genera_una_sola_alerta(
    client: TestClient, db: Session, normal_user_token_headers: dict[str, str]
) -> None:
    producto = create_random_producto(db, alerta_caducidad=True)
    mover(db, producto, TipoTransaccion.entrada, 3, vence_en_dias=DIAS)
    for _ in range(3):
        r = client.get(
            f"{settings.API_V1_STR}/alertas/", headers=normal_user_token_headers
        )
        assert r.status_code == 200
    alertas = alertas_caducidad(db, producto)
    assert len(alertas) == 1
    assert alertas[0].estado == EstadoAlerta.activa
    assert alertas[0].transaccion_id is not None


def test_sin_alerta_si_vence_lejos_sin_stock_o_desactivada(db: Session) -> None:
    lejos = create_random_producto(db, alerta_caducidad=True)
    mover(db, lejos, TipoTransaccion.entrada, 3, vence_en_dias=DIAS + 1)

    desactivada = create_random_producto(db, alerta_caducidad=False)
    mover(db, desactivada, TipoTransaccion.entrada, 3, vence_en_dias=1)

    sin_stock = create_random_producto(db, alerta_caducidad=True)
    mover(db, sin_stock, TipoTransaccion.entrada, 3, vence_en_dias=DIAS + 1)
    mover(db, sin_stock, TipoTransaccion.salida, 3)

    crud.sincronizar_alertas_caducidad(session=db)
    db.commit()
    for producto in (lejos, desactivada, sin_stock):
        assert alertas_caducidad(db, producto) == []


def test_lote_gastado_antes_de_avisar_no_sale_como_vencido(db: Session) -> None:
    producto = create_random_producto(db, alerta_caducidad=True)
    # Lote A: vence lejos, así que no avisa; se gasta entero
    mover(db, producto, TipoTransaccion.entrada, 10, vence_en_dias=DIAS + 10)
    mover(db, producto, TipoTransaccion.salida, 10)
    # Pasa el tiempo: la fecha del lote A ya pasó
    [lote_a] = db.exec(
        select(Transaccion)
        .where(Transaccion.producto_id == producto.id)
        .where(Transaccion.tipo == TipoTransaccion.entrada)
    ).all()
    lote_a.fecha_vencimiento = get_datetime_utc().date() - timedelta(days=3)
    db.add(lote_a)
    db.commit()
    # Lote B: con stock otra vez, el lote A no debe salir como vencido
    mover(db, producto, TipoTransaccion.entrada, 5, vence_en_dias=DIAS + 20)
    crud.sincronizar_alertas_caducidad(session=db)
    db.commit()
    activas = [
        a for a in alertas_caducidad(db, producto) if a.estado == EstadoAlerta.activa
    ]
    assert activas == []


def restantes(db: Session, producto: Producto) -> list[int]:
    """Lo que queda de cada lote del producto, en orden de llegada."""
    restante = crud.restante_por_lote()
    return list(
        db.exec(
            select(restante.c.restante)
            .join(Transaccion, col(Transaccion.id) == restante.c.transaccion_id)
            .where(Transaccion.producto_id == producto.id)
            .order_by(col(Transaccion.fecha))
        ).all()
    )


def test_las_salidas_gastan_primero_el_lote_mas_viejo(db: Session) -> None:
    producto = create_random_producto(db)
    mover(db, producto, TipoTransaccion.entrada, 10)
    mover(db, producto, TipoTransaccion.entrada, 5)
    assert restantes(db, producto) == [10, 5]
    mover(db, producto, TipoTransaccion.salida, 12)
    assert restantes(db, producto) == [0, 3]
    # Un lote gastado sigue en 0 cuando entra stock nuevo
    mover(db, producto, TipoTransaccion.entrada, 4)
    assert restantes(db, producto) == [0, 3, 4]
    mover(db, producto, TipoTransaccion.salida, 7)
    assert restantes(db, producto) == [0, 0, 0]


def test_lote_gastado_cierra_su_alerta_aunque_quede_stock(db: Session) -> None:
    producto = create_random_producto(db, alerta_caducidad=True)
    mover(db, producto, TipoTransaccion.entrada, 3, vence_en_dias=1)
    mover(db, producto, TipoTransaccion.entrada, 5, vence_en_dias=DIAS + 10)
    [alerta] = alertas_caducidad(db, producto)
    assert alerta.estado == EstadoAlerta.activa
    # Gasta el lote que vence mañana, pero al producto le quedan 5
    mover(db, producto, TipoTransaccion.salida, 3)
    [alerta] = alertas_caducidad(db, producto)
    assert alerta.estado == EstadoAlerta.cerrada


def test_salida_a_cero_cierra_y_lote_vencido_sigue_activo(db: Session) -> None:
    agotado = create_random_producto(db, alerta_caducidad=True)
    mover(db, agotado, TipoTransaccion.entrada, 2, vence_en_dias=1)
    assert len(alertas_caducidad(db, agotado)) == 1
    mover(db, agotado, TipoTransaccion.salida, 2)
    [alerta] = alertas_caducidad(db, agotado)
    assert alerta.estado == EstadoAlerta.cerrada
    assert alerta.fecha_cierre is not None

    # A closed alert stays closed even if the producto gets stock again
    mover(db, agotado, TipoTransaccion.entrada, 1, vence_en_dias=DIAS + 10)
    assert [a.estado for a in alertas_caducidad(db, agotado)] == [EstadoAlerta.cerrada]

    vencido = create_random_producto(db, alerta_caducidad=True)
    mover(db, vencido, TipoTransaccion.entrada, 2, vence_en_dias=-3)
    crud.sincronizar_alertas_caducidad(session=db)
    db.commit()
    [alerta] = alertas_caducidad(db, vencido)
    assert alerta.estado == EstadoAlerta.activa


def test_alertas_traen_fecha_y_cantidad_del_lote(
    client: TestClient, db: Session, normal_user_token_headers: dict[str, str]
) -> None:
    producto = create_random_producto(db, alerta_caducidad=True, stock_minimo=10)
    mover(db, producto, TipoTransaccion.entrada, 5, vence_en_dias=-3)
    mover(db, producto, TipoTransaccion.salida, 3)
    r = client.get(f"{settings.API_V1_STR}/alertas/", headers=normal_user_token_headers)
    mias = {
        a["tipo"]: a for a in r.json()["data"] if a["producto_id"] == str(producto.id)
    }
    vence = get_datetime_utc().date() + timedelta(days=-3)
    assert mias["caducidad"]["fecha_vencimiento"] == vence.isoformat()
    assert mias["caducidad"]["lote_cantidad"] == 5
    assert mias["caducidad"]["lote_restante"] == 2
    assert mias["stock_minimo"]["fecha_vencimiento"] is None
    assert mias["stock_minimo"]["lote_cantidad"] is None
    assert mias["stock_minimo"]["lote_restante"] is None


def test_descartar_alerta_de_caducidad(
    client: TestClient, db: Session, normal_user_token_headers: dict[str, str]
) -> None:
    h = normal_user_token_headers
    API = settings.API_V1_STR
    producto = create_random_producto(db, alerta_caducidad=True, stock_minimo=10)
    mover(db, producto, TipoTransaccion.entrada, 3, vence_en_dias=1)
    [alerta] = alertas_caducidad(db, producto)

    r = client.post(f"{API}/alertas/{alerta.id}/cerrar", headers=h)
    assert r.status_code == 200
    assert r.json()["estado"] == "cerrada"
    assert r.json()["fecha_cierre"] is not None
    # Doesn't come back on the next sync
    activas = client.get(f"{API}/alertas/", headers=h).json()["data"]
    assert str(alerta.id) not in [a["id"] for a in activas]
    assert alertas_caducidad(db, producto)[0].estado == EstadoAlerta.cerrada

    db.expire_all()
    stock = db.exec(
        select(Alerta).where(
            Alerta.producto_id == producto.id,
            Alerta.tipo == TipoAlerta.stock_minimo,
        )
    ).one()
    r = client.post(f"{API}/alertas/{stock.id}/cerrar", headers=h)
    assert r.status_code == 400
    db.refresh(stock)
    assert stock.estado == EstadoAlerta.activa

    r = client.post(f"{API}/alertas/{uuid.uuid4()}/cerrar", headers=h)
    assert r.status_code == 404


def test_hoy_es_el_dia_de_colombia(monkeypatch: pytest.MonkeyPatch) -> None:
    # 20:00 en Bogotá es la 01:00 UTC del día siguiente
    class Reloj(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> Any:
            return datetime(2026, 12, 16, 1, 0, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(crud, "datetime", Reloj)
    assert crud.hoy() == date(2026, 12, 15)


def test_dar_de_baja_registra_la_merma_y_cierra_la_alerta(
    client: TestClient, db: Session, normal_user_token_headers: dict[str, str]
) -> None:
    h = normal_user_token_headers
    API = settings.API_V1_STR
    producto = create_random_producto(db, alerta_caducidad=True)
    mover(db, producto, TipoTransaccion.entrada, 3, vence_en_dias=-2)
    mover(db, producto, TipoTransaccion.entrada, 5, vence_en_dias=DIAS + 10)
    [alerta] = alertas_caducidad(db, producto)

    r = client.post(
        f"{API}/alertas/{alerta.id}/dar-de-baja", headers=h, json={"cantidad": 3}
    )
    assert r.status_code == 200, r.text
    assert (r.json()["tipo"], r.json()["motivo"]) == ("salida", "merma")
    assert crud.get_stock(session=db, producto_id=producto.id) == 5
    [alerta] = alertas_caducidad(db, producto)
    assert alerta.estado == EstadoAlerta.cerrada

    # Already closed: no second baja
    r = client.post(
        f"{API}/alertas/{alerta.id}/dar-de-baja", headers=h, json={"cantidad": 1}
    )
    assert r.status_code == 400
    assert crud.get_stock(session=db, producto_id=producto.id) == 5


def test_dar_de_baja_sin_stock_no_guarda_nada(
    client: TestClient, db: Session, normal_user_token_headers: dict[str, str]
) -> None:
    h = normal_user_token_headers
    API = settings.API_V1_STR
    producto = create_random_producto(db, alerta_caducidad=True, stock_minimo=10)
    mover(db, producto, TipoTransaccion.entrada, 3, vence_en_dias=-2)
    [alerta] = alertas_caducidad(db, producto)

    r = client.post(
        f"{API}/alertas/{alerta.id}/dar-de-baja", headers=h, json={"cantidad": 4}
    )
    assert r.status_code == 400
    assert "hay 3" in r.json()["detail"]
    assert crud.get_stock(session=db, producto_id=producto.id) == 3
    [alerta] = alertas_caducidad(db, producto)
    assert alerta.estado == EstadoAlerta.activa

    r = client.post(
        f"{API}/alertas/{alerta.id}/dar-de-baja", headers=h, json={"cantidad": 0}
    )
    assert r.status_code == 422

    stock = db.exec(
        select(Alerta).where(
            Alerta.producto_id == producto.id,
            Alerta.tipo == TipoAlerta.stock_minimo,
        )
    ).one()
    r = client.post(
        f"{API}/alertas/{stock.id}/dar-de-baja", headers=h, json={"cantidad": 1}
    )
    assert r.status_code == 400

    r = client.post(
        f"{API}/alertas/{uuid.uuid4()}/dar-de-baja", headers=h, json={"cantidad": 1}
    )
    assert r.status_code == 404
