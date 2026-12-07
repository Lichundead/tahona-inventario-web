from datetime import timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.core.config import settings
from app.models import get_datetime_utc
from tests.api.routes.test_inventario import mover
from tests.utils.inventario import create_random_producto

API = settings.API_V1_STR


def test_historial_dice_quien_registro(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    r = mover(client, normal_user_token_headers, p.id, "entrada", 5)
    assert r.status_code == 200
    quien = r.json()["usuario"]
    assert quien

    r = client.get(
        f"{API}/transacciones/",
        headers=normal_user_token_headers,
        params={"producto_id": str(p.id)},
    )
    assert [t["usuario"] for t in r.json()["data"]] == [quien]


def test_filtrar_transacciones_por_fecha(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    h = normal_user_token_headers
    assert mover(client, h, p.id, "entrada", 5).status_code == 200
    ahora = get_datetime_utc()

    def contar(**rango: str) -> int:
        params = {"producto_id": str(p.id)} | rango
        r = client.get(f"{API}/transacciones/", headers=h, params=params)
        assert r.status_code == 200
        return int(r.json()["count"])

    antes = (ahora - timedelta(hours=1)).isoformat()
    despues = (ahora + timedelta(hours=1)).isoformat()
    assert contar(desde=antes) == 1
    assert contar(desde=despues) == 0
    assert contar(hasta=antes) == 0
    assert contar(desde=antes, hasta=despues) == 1
