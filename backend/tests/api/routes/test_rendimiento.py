import gzip
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, text
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.core.db import engine
from app.models import TipoTransaccion, TransaccionCreate
from tests.utils.inventario import create_random_producto
from tests.utils.user import create_random_user

API = settings.API_V1_STR
FRONTEND_ASSETS = Path(__file__).resolve().parents[3] / "app" / "frontend" / "assets"


@contextmanager
def contar_sql() -> Generator[dict[str, int]]:
    conteo = {"queries": 0, "commits": 0}

    def _on_exec(
        _conn: Any,
        _cursor: Any,
        _statement: str,
        _parameters: Any,
        _context: Any,
        _executemany: bool,
    ) -> None:
        conteo["queries"] += 1

    def _on_commit(_conn: Any) -> None:
        conteo["commits"] += 1

    event.listen(engine, "before_cursor_execute", _on_exec)
    event.listen(engine, "commit", _on_commit)
    try:
        yield conteo
    finally:
        event.remove(engine, "before_cursor_execute", _on_exec)
        event.remove(engine, "commit", _on_commit)


def test_presupuesto_de_consultas_en_lecturas(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    db: Session,
) -> None:
    """Cada listado debe resolverse con get_current_user + 1 consulta de datos,
    sin SELECT count(*) aparte ni COMMIT vacíos en lecturas repetidas."""
    autor = create_random_user(db)
    producto = create_random_producto(db, stock_minimo=20, alerta_caducidad=True)
    vence = crud.hoy() + timedelta(days=2)
    for _ in range(3):
        crud.registrar_transaccion(
            session=db,
            producto=producto,
            transaccion_in=TransaccionCreate(
                tipo=TipoTransaccion.entrada,
                cantidad=5,
                fecha_vencimiento=vence,
                producto_id=producto.id,
            ),
            usuario_id=autor.id,
        )

    # Primera lectura del día: deja sincronizada la fecha de hoy
    r0 = client.get(f"{API}/alertas/?limit=1000", headers=superuser_token_headers)
    assert r0.status_code == 200

    ahora = datetime.now(UTC)
    desde = (ahora - timedelta(days=1)).isoformat()
    hasta = (ahora + timedelta(days=1)).isoformat()

    rutas: list[tuple[str, dict[str, Any], int]] = [
        (f"{API}/users/me", {}, 1),
        (f"{API}/users/", {"limit": 100}, 2),
        (f"{API}/categorias/", {"limit": 1000}, 2),
        (f"{API}/productos/", {"limit": 1000}, 2),
        # limit=1 fuerza count > limit para cubrir también COUNT(*) OVER()
        (f"{API}/transacciones/", {"limit": 1}, 2),
        (f"{API}/informes/resumen", {"desde": desde, "hasta": hasta}, 2),
        (f"{API}/alertas/", {"limit": 1000}, 2),
    ]

    for ruta, params, max_queries in rutas:
        with contar_sql() as c:
            r = client.get(ruta, params=params, headers=superuser_token_headers)
        assert r.status_code == 200, (ruta, r.text)
        assert c["commits"] == 0, f"{ruta} hizo COMMIT en una lectura"
        assert c["queries"] <= max_queries, (
            f"{ruta} ejecutó {c['queries']} consultas SQL (máximo {max_queries})"
        )


def test_paginacion_fuera_de_rango_conserva_total_exacto(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    db: Session,
) -> None:
    autor = create_random_user(db)
    producto = create_random_producto(db, stock_minimo=10, alerta_caducidad=True)
    crud.registrar_transaccion(
        session=db,
        producto=producto,
        transaccion_in=TransaccionCreate(
            tipo=TipoTransaccion.entrada,
            cantidad=2,
            fecha_vencimiento=crud.hoy() + timedelta(days=1),
            producto_id=producto.id,
        ),
        usuario_id=autor.id,
    )

    for ruta in ("users", "categorias", "productos", "transacciones", "alertas"):
        primera = client.get(
            f"{API}/{ruta}/",
            params={"skip": 0, "limit": 1000},
            headers=superuser_token_headers,
        ).json()
        vacia = client.get(
            f"{API}/{ruta}/",
            params={"skip": 9999, "limit": 10},
            headers=superuser_token_headers,
        ).json()
        assert vacia["data"] == []
        assert vacia["count"] == primera["count"] > 0


def test_get_alertas_resincroniza_al_avanzar_de_dia(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    hoy_real = crud.hoy()
    autor = create_random_user(db)
    producto = create_random_producto(db, alerta_caducidad=True)
    # Vence pasado el umbral de hoy (DIAS + 1): hoy todavía no genera alerta
    crud.registrar_transaccion(
        session=db,
        producto=producto,
        transaccion_in=TransaccionCreate(
            tipo=TipoTransaccion.entrada,
            cantidad=4,
            fecha_vencimiento=hoy_real
            + timedelta(days=settings.DIAS_AVISO_CADUCIDAD + 1),
            producto_id=producto.id,
        ),
        usuario_id=autor.id,
    )

    r_hoy = client.get(f"{API}/alertas/?limit=1000", headers=normal_user_token_headers)
    assert not any(
        a["producto_id"] == str(producto.id) and a["tipo"] == "caducidad"
        for a in r_hoy.json()["data"]
    )

    # Al día siguiente entra en la ventana de aviso: GET /alertas debe abrirla
    monkeypatch.setattr(crud, "hoy", lambda: hoy_real + timedelta(days=1))
    try:
        r_manana = client.get(
            f"{API}/alertas/?limit=1000", headers=normal_user_token_headers
        )
        assert any(
            a["producto_id"] == str(producto.id) and a["tipo"] == "caducidad"
            for a in r_manana.json()["data"]
        )
    finally:
        crud.limpiar_cache_caducidad()


def test_indice_alerta_producto_id_existe(db: Session) -> None:
    indices = {
        nombre
        for (nombre,) in db.execute(
            text("SELECT indexname FROM pg_indexes WHERE tablename = 'alerta'")
        ).all()
    }
    assert "ix_alerta_producto_id" in indices


def test_presupuesto_bundle_inicial_gzip() -> None:
    chunks = sorted(FRONTEND_ASSETS.glob("index-*.js"))
    if not chunks:
        pytest.skip("Frontend no compilado en backend/app/frontend/assets")
    comprimido = len(gzip.compress(chunks[0].read_bytes()))
    assert comprimido < 200 * 1024, (
        f"El bundle inicial {chunks[0].name} pesa {comprimido / 1024:.1f} KiB gzip "
        "(presupuesto < 200 KiB)"
    )
