import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.core.config import settings
from app.models import MotivoSalida, Producto, TipoTransaccion, Transaccion
from tests.utils.inventario import create_random_producto
from tests.utils.user import create_random_user

API = settings.API_V1_STR
ENTRADA, SALIDA = TipoTransaccion.entrada, TipoTransaccion.salida
# A past day at midnight UTC, so "after the period" is still before now
DIA = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(
    days=10
)


def mover(
    db: Session,
    producto: Producto,
    tipo: TipoTransaccion,
    cantidad: int,
    fecha: datetime,
    es_ajuste: bool = False,
    motivo: MotivoSalida = MotivoSalida.consumo,
) -> None:
    # Straight to the DB: the API always stamps fecha with now
    db.add(
        Transaccion(
            tipo=tipo,
            cantidad=cantidad,
            es_ajuste=es_ajuste,
            motivo=motivo,
            fecha=fecha,
            producto_id=producto.id,
            usuario_id=create_random_user(db).id,
        )
    )
    db.commit()


def resumen(
    client: TestClient,
    headers: dict[str, str],
    producto_id: uuid.UUID,
    desde: datetime,
    hasta: datetime,
) -> dict[str, Any]:
    r = client.get(
        f"{API}/informes/resumen",
        headers=headers,
        params={"desde": desde.isoformat(), "hasta": hasta.isoformat()},
    )
    assert r.status_code == 200, r.text
    (fila,) = [f for f in r.json()["data"] if f["producto_id"] == str(producto_id)]
    return fila


def test_resumen_cuadra_con_el_stock(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    h = normal_user_token_headers
    p = create_random_producto(db, precio_unitario=2500)
    mover(db, p, ENTRADA, 10, DIA - timedelta(days=1))
    mover(db, p, ENTRADA, 5, DIA + timedelta(hours=1))
    mover(db, p, SALIDA, 3, DIA + timedelta(hours=2))
    mover(db, p, SALIDA, 1, DIA + timedelta(hours=3), es_ajuste=True)
    mover(db, p, ENTRADA, 7, DIA + timedelta(days=1, hours=1))

    fila = resumen(client, h, p.id, DIA, DIA + timedelta(days=1))
    assert fila["nombre"] == p.nombre
    assert fila["unidad"] == "bulto"
    # The ajuste comes apart, with its sign, not inside salidas
    assert (fila["stock_inicial"], fila["entradas"], fila["salidas"]) == (10, 5, 3)
    assert fila["ajustes"] == -1
    assert fila["stock_final"] == 11
    assert fila["stock_minimo"] == p.stock_minimo
    assert (fila["precio_unitario"], fila["precio_promedio"]) == (2500, 2500)

    # El cuerpo también incluye cuántos movimientos de entrada y de salida hubo
    # en el periodo (ajustes incluidos), igual que contar /transacciones por tipo
    cuerpo = client.get(
        f"{API}/informes/resumen",
        headers=h,
        params={
            "desde": DIA.isoformat(),
            "hasta": (DIA + timedelta(days=1)).isoformat(),
        },
    ).json()
    assert (cuerpo["entradas"], cuerpo["salidas"]) == (1, 2)

    hasta_hoy = resumen(client, h, p.id, DIA, datetime.now(UTC) + timedelta(minutes=1))
    r = client.get(f"{API}/productos/{p.id}", headers=h)
    assert hasta_hoy["stock_final"] == r.json()["stock"] == 18


def test_mermas_son_parte_de_las_salidas_del_periodo(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    MERMA = MotivoSalida.merma
    mover(db, p, ENTRADA, 10, DIA - timedelta(days=1))
    mover(db, p, SALIDA, 1, DIA - timedelta(hours=1), motivo=MERMA)  # before
    mover(db, p, SALIDA, 2, DIA + timedelta(hours=1))
    mover(db, p, SALIDA, 3, DIA + timedelta(hours=2), motivo=MERMA)

    fila = resumen(
        client, normal_user_token_headers, p.id, DIA, DIA + timedelta(days=1)
    )
    assert (fila["salidas"], fila["mermas"], fila["stock_final"]) == (5, 3, 4)


def test_movimientos_cuenta_registros_del_periodo_sin_ajustes(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    mover(db, p, ENTRADA, 50, DIA - timedelta(hours=1))  # before
    mover(db, p, ENTRADA, 5, DIA + timedelta(hours=1))
    mover(db, p, SALIDA, 3, DIA + timedelta(hours=2))
    mover(db, p, SALIDA, 1, DIA + timedelta(hours=3), motivo=MotivoSalida.merma)
    mover(db, p, SALIDA, 2, DIA + timedelta(hours=4), es_ajuste=True)

    fila = resumen(
        client, normal_user_token_headers, p.id, DIA, DIA + timedelta(days=1)
    )
    assert fila["movimientos"] == 3


def test_desde_cuenta_y_hasta_no(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    hasta = DIA + timedelta(days=1)
    mover(db, p, ENTRADA, 2, DIA)
    mover(db, p, ENTRADA, 3, hasta)

    fila = resumen(client, normal_user_token_headers, p.id, DIA, hasta)
    assert (fila["stock_inicial"], fila["entradas"], fila["stock_final"]) == (0, 2, 2)


def test_limites_en_hora_local(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # 20:00 at UTC-5 is 01:00 UTC the next day, and still belongs to the local day
    p = create_random_producto(db)
    desde = datetime.fromisoformat(f"{DIA.date()}T00:00:00-05:00")
    mover(db, p, SALIDA, 1, desde + timedelta(hours=20))
    mover(db, p, ENTRADA, 4, desde - timedelta(days=1))

    fila = resumen(
        client, normal_user_token_headers, p.id, desde, desde + timedelta(days=1)
    )
    assert (fila["stock_inicial"], fila["salidas"], fila["stock_final"]) == (4, 1, 3)


def test_dias_cuenta_los_movimientos_de_cada_dia_local(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # A month no other test writes to: the counts are of every producto
    desde = datetime.fromisoformat("2001-03-01T00:00:00-05:00")
    hasta = datetime.fromisoformat("2001-04-01T00:00:00-05:00")
    p = create_random_producto(db)
    mover(db, p, ENTRADA, 9, desde - timedelta(seconds=1))  # before
    mover(db, p, ENTRADA, 9, desde)
    # 20:00 at UTC-5 is already the next day in UTC
    mover(db, p, SALIDA, 1, desde + timedelta(hours=20))
    mover(db, p, SALIDA, 1, desde + timedelta(hours=21), es_ajuste=True)
    mover(db, p, SALIDA, 1, hasta - timedelta(seconds=1))
    mover(db, p, SALIDA, 1, hasta)  # after

    url = f"{API}/informes/dias"
    params = {"desde": desde.isoformat(), "hasta": hasta.isoformat()}
    r = client.get(url, headers=normal_user_token_headers, params=params)
    assert r.status_code == 200, r.text
    assert r.json() == {"0": 3, "30": 1}
    assert client.get(url, params=params).status_code == 401


def test_productos_sin_movimientos_en_el_periodo(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    h = normal_user_token_headers
    sin_nada = create_random_producto(db)
    antiguo = create_random_producto(db)
    mover(db, antiguo, ENTRADA, 6, DIA - timedelta(days=3))
    hasta = DIA + timedelta(days=1)

    fila = resumen(client, h, sin_nada.id, DIA, hasta)
    assert (fila["stock_inicial"], fila["entradas"], fila["salidas"]) == (0, 0, 0)
    fila = resumen(client, h, antiguo.id, DIA, hasta)
    assert (fila["stock_inicial"], fila["entradas"], fila["salidas"]) == (6, 0, 0)
    assert fila["stock_final"] == 6


def test_periodo_invalido(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    url = f"{API}/informes/resumen"
    h = normal_user_token_headers
    al_reves = {"desde": "2026-11-02T00:00:00Z", "hasta": "2026-11-01T00:00:00Z"}
    assert client.get(url, headers=h, params=al_reves).status_code == 400
    sin_zona = {"desde": "2026-11-01T00:00:00", "hasta": "2026-11-02T00:00:00"}
    assert client.get(url, headers=h, params=sin_zona).status_code == 422
    assert client.get(url, params=al_reves).status_code == 401


def test_producto_eliminado_sale_solo_en_periodos_en_que_existia(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db)
    mover(db, p, ENTRADA, 5, DIA + timedelta(hours=10))
    p.eliminado_en = DIA + timedelta(days=2)
    db.add(p)
    db.commit()

    def ids(desde: datetime, hasta: datetime) -> list[str]:
        r = client.get(
            f"{API}/informes/resumen",
            headers=h,
            params={"desde": desde.isoformat(), "hasta": hasta.isoformat()},
        )
        return [f["producto_id"] for f in r.json()["data"]]

    # El día de la entrada y el de la eliminación, sí; después, no
    assert resumen(client, h, p.id, DIA, DIA + timedelta(days=1))["entradas"] == 5
    assert str(p.id) in ids(DIA + timedelta(days=2), DIA + timedelta(days=3))
    assert str(p.id) not in ids(DIA + timedelta(days=3), DIA + timedelta(days=4))
