import uuid
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import httpx
from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models import Categoria, Producto
from tests.utils.inventario import create_random_categoria, create_random_producto
from tests.utils.utils import random_lower_string

API = settings.API_V1_STR


def mover(
    client: TestClient,
    headers: dict[str, str],
    producto_id: uuid.UUID,
    tipo: str,
    cantidad: int,
    **extra: Any,
) -> httpx.Response:
    data = {"producto_id": str(producto_id), "tipo": tipo, "cantidad": cantidad}
    return client.post(f"{API}/transacciones/", headers=headers, json=data | extra)


def stock(client: TestClient, headers: dict[str, str], producto_id: uuid.UUID) -> int:
    r = client.get(f"{API}/productos/{producto_id}", headers=headers)
    assert r.status_code == 200
    return int(r.json()["stock"])


def alertas(
    client: TestClient, headers: dict[str, str], producto_id: uuid.UUID, estado: str
) -> list[dict[str, Any]]:
    r = client.get(f"{API}/alertas/", headers=headers, params={"estado": estado})
    return [a for a in r.json()["data"] if a["producto_id"] == str(producto_id)]


def test_entrada_suma_al_stock(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # CA-02
    p = create_random_producto(db)
    assert (
        mover(client, normal_user_token_headers, p.id, "entrada", 10).status_code == 200
    )
    assert (
        mover(client, normal_user_token_headers, p.id, "entrada", 5).status_code == 200
    )
    assert stock(client, normal_user_token_headers, p.id) == 15


def test_salida_mayor_al_stock_se_rechaza(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # CA-03, RN-04
    p = create_random_producto(db)
    mover(client, normal_user_token_headers, p.id, "entrada", 3)
    r = mover(client, normal_user_token_headers, p.id, "salida", 5)
    assert r.status_code == 400
    assert r.json()["detail"] == "Stock insuficiente: hay 3 bulto"
    assert stock(client, normal_user_token_headers, p.id) == 3


def test_cantidad_no_positiva_se_rechaza(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # RN-03, EA-04
    p = create_random_producto(db)
    for cantidad in (0, -1):
        r = mover(client, normal_user_token_headers, p.id, "entrada", cantidad)
        assert r.status_code == 422


def test_alerta_stock_minimo_se_abre_una_vez_y_se_cierra(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    h = normal_user_token_headers
    p = create_random_producto(db, stock_minimo=10)
    mover(client, h, p.id, "entrada", 12)
    assert alertas(client, h, p.id, "activa") == []
    # CA-04
    mover(client, h, p.id, "salida", 4)
    assert stock(client, h, p.id) == 8
    assert len(alertas(client, h, p.id, "activa")) == 1
    # CA-05
    mover(client, h, p.id, "salida", 2)
    assert len(alertas(client, h, p.id, "activa")) == 1
    # CA-06
    mover(client, h, p.id, "entrada", 10)
    assert stock(client, h, p.id) == 16
    assert alertas(client, h, p.id, "activa") == []
    assert len(alertas(client, h, p.id, "cerrada")) == 1


def test_ajuste_solo_superusuario_y_conserva_historial(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
    db: Session,
) -> None:
    p = create_random_producto(db)
    mover(client, normal_user_token_headers, p.id, "entrada", 10)
    mover(client, normal_user_token_headers, p.id, "salida", 5)  # the wrong one
    r = mover(client, normal_user_token_headers, p.id, "entrada", 5, es_ajuste=True)
    assert r.status_code == 403
    # CA-10
    r = mover(client, superuser_token_headers, p.id, "entrada", 5, es_ajuste=True)
    assert r.status_code == 200
    assert stock(client, superuser_token_headers, p.id) == 10
    r = client.get(
        f"{API}/transacciones/",
        headers=superuser_token_headers,
        params={"producto_id": str(p.id)},
    )
    assert r.json()["count"] == 3


def test_filtrar_transacciones_por_tipo(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    h = normal_user_token_headers

    entrada = mover(client, h, p.id, "entrada", 10)
    salida = mover(client, h, p.id, "salida", 3)

    assert entrada.status_code == 200
    assert salida.status_code == 200

    r_entradas = client.get(
        f"{API}/transacciones/",
        headers=h,
        params={"producto_id": str(p.id), "tipo": "entrada"},
    )
    r_salidas = client.get(
        f"{API}/transacciones/",
        headers=h,
        params={"producto_id": str(p.id), "tipo": "salida"},
    )

    assert r_entradas.status_code == 200
    assert r_salidas.status_code == 200

    entradas_data = r_entradas.json()["data"]
    salidas_data = r_salidas.json()["data"]

    assert r_entradas.json()["count"] == 1
    assert r_salidas.json()["count"] == 1
    assert all(t["tipo"] == "entrada" for t in entradas_data)
    assert all(t["tipo"] == "salida" for t in salidas_data)


def test_fecha_vencimiento_segun_producto(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    h = normal_user_token_headers
    p = create_random_producto(db, alerta_caducidad=True)
    assert mover(client, h, p.id, "entrada", 2).status_code == 400
    r = mover(client, h, p.id, "entrada", 2, fecha_vencimiento="2026-12-01")
    assert r.status_code == 200
    assert r.json()["fecha_vencimiento"] == "2026-12-01"
    r = mover(client, h, p.id, "salida", 1, fecha_vencimiento="2026-12-01")
    assert r.status_code == 400
    sin_control = create_random_producto(db, alerta_caducidad=False)
    assert mover(client, h, sin_control.id, "entrada", 2).status_code == 200


def test_usuario_normal_no_gestiona_catalogo(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # CA-09, RNF-002
    categoria = create_random_categoria(db)
    r = client.post(
        f"{API}/productos/",
        headers=normal_user_token_headers,
        json={"nombre": random_lower_string(), "categoria_id": str(categoria.id)},
    )
    assert r.status_code == 403
    r = client.post(
        f"{API}/categorias/",
        headers=normal_user_token_headers,
        json={"nombre": random_lower_string()},
    )
    assert r.status_code == 403

    # Editar y borrar también, aunque se llame a la URL directamente. La
    # categoría no tiene productos: si el 403 fallara, el borrado sí pasaría
    producto = create_random_producto(db)
    rutas: dict[str, Producto | Categoria] = {
        f"{API}/productos/{producto.id}": producto,
        f"{API}/categorias/{categoria.id}": categoria,
    }
    for url, objeto in rutas.items():
        nombre = objeto.nombre
        r = client.patch(url, headers=normal_user_token_headers, json={"nombre": "x"})
        assert r.status_code == 403
        r = client.delete(url, headers=normal_user_token_headers)
        assert r.status_code == 403
        db.refresh(objeto)
        assert objeto.nombre == nombre


def test_superusuario_crea_producto(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    categoria = create_random_categoria(db)
    data = {
        "nombre": random_lower_string(),
        "unidad": "botella",
        "stock_minimo": 4,
        "categoria_id": str(categoria.id),
    }
    r = client.post(f"{API}/productos/", headers=superuser_token_headers, json=data)
    assert r.status_code == 200
    content = r.json()
    assert content["unidad"] == "botella"
    assert content["stock"] == 0
    assert content["alerta_caducidad"] is True
    # RN-09
    r = client.post(f"{API}/productos/", headers=superuser_token_headers, json=data)
    assert r.status_code == 409


def test_precio_unitario_por_defecto_editable_y_no_negativo(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    categoria = create_random_categoria(db)
    data = {"nombre": random_lower_string(), "categoria_id": str(categoria.id)}
    r = client.post(f"{API}/productos/", headers=h, json=data)
    assert r.json()["precio_unitario"] == 0
    id = r.json()["id"]
    url = f"{API}/productos/{id}"
    r = client.patch(url, headers=h, json={"precio_unitario": 15000})
    assert r.json()["precio_unitario"] == 15000
    assert client.get(url, headers=h).json()["precio_unitario"] == 15000
    listado = client.get(f"{API}/productos/", headers=h, params={"limit": 1000})
    precios = {p["id"]: p["precio_unitario"] for p in listado.json()["data"]}
    assert precios[id] == 15000
    assert client.patch(url, headers=h, json={"precio_unitario": -1}).status_code == 422
    r = client.post(
        f"{API}/productos/",
        headers=h,
        json=data | {"nombre": random_lower_string(), "precio_unitario": -1},
    )
    assert r.status_code == 422


def test_crear_producto_con_minimo_abre_alerta(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    categoria = create_random_categoria(db)
    data = {"nombre": random_lower_string(), "categoria_id": str(categoria.id)}
    con_minimo = client.post(
        f"{API}/productos/", headers=h, json=data | {"stock_minimo": 3}
    ).json()
    assert len(alertas(client, h, uuid.UUID(con_minimo["id"]), "activa")) == 1
    sin_minimo = client.post(
        f"{API}/productos/",
        headers=h,
        json=data | {"nombre": random_lower_string(), "stock_minimo": 0},
    ).json()
    assert alertas(client, h, uuid.UUID(sin_minimo["id"]), "activa") == []


def test_no_se_elimina_categoria_con_productos(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    # CA-07, RN-08
    p = create_random_producto(db)
    r = client.delete(
        f"{API}/categorias/{p.categoria_id}", headers=superuser_token_headers
    )
    assert r.status_code == 409
    assert r.json()["detail"] == (
        "No se puede completar: el registro tiene datos asociados"
    )
    r = client.get(f"{API}/categorias/", headers=superuser_token_headers)
    assert str(p.categoria_id) in [c["id"] for c in r.json()["data"]]


def test_eliminar_producto_con_movimientos_lo_oculta_y_ajusta_el_stock(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    # RN-07: con movimientos no se borra; se marca como eliminado
    h = superuser_token_headers
    p = create_random_producto(db, stock_minimo=5, alerta_caducidad=True)
    vence = (crud.hoy() + timedelta(days=1)).isoformat()
    mover(client, h, p.id, "entrada", 3, fecha_vencimiento=vence)
    assert len(alertas(client, h, p.id, "activa")) == 2  # stock y caducidad

    r = client.delete(f"{API}/productos/{p.id}", headers=h)
    assert r.status_code == 200
    assert "ajuste de salida de 3 bulto" in r.json()["message"]
    producto = client.get(f"{API}/productos/{p.id}", headers=h).json()
    assert producto["eliminado_en"] is not None
    assert producto["stock"] == 0
    # El historial se conserva, con el ajuste que lo dejó en 0
    r = client.get(
        f"{API}/transacciones/", headers=h, params={"producto_id": str(p.id)}
    )
    movs = r.json()["data"]
    assert [(m["tipo"], m["cantidad"], m["es_ajuste"]) for m in movs] == [
        ("salida", 3, True),
        ("entrada", 3, False),
    ]
    # El ajuste a 0 no abre la alerta de stock mínimo y cierra las que había
    assert alertas(client, h, p.id, "activa") == []
    r = mover(client, h, p.id, "entrada", 1, fecha_vencimiento=vence)
    assert r.status_code == 400
    assert client.delete(f"{API}/productos/{p.id}", headers=h).status_code == 400

    # Sin movimientos se borra del todo
    vacio = create_random_producto(db)
    r = client.delete(f"{API}/productos/{vacio.id}", headers=h)
    assert r.status_code == 200
    assert client.get(f"{API}/productos/{vacio.id}", headers=h).status_code == 404


def test_restaurar_producto_eliminado(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db, stock_minimo=2)
    mover(client, h, p.id, "entrada", 4)
    client.delete(f"{API}/productos/{p.id}", headers=h)

    # Su nombre sigue ocupado: el error dice cómo recuperarlo
    data = {"nombre": p.nombre, "categoria_id": str(p.categoria_id)}
    r = client.post(f"{API}/productos/", headers=h, json=data)
    assert r.status_code == 409
    assert "Restáuralo" in r.json()["detail"]

    r = client.post(f"{API}/productos/{p.id}/restaurar", headers=h)
    assert r.status_code == 200
    assert r.json()["eliminado_en"] is None
    assert r.json()["stock"] == 0
    # Vuelve con stock 0 bajo su mínimo, así que abre su alerta
    assert len(alertas(client, h, p.id, "activa")) == 1
    assert mover(client, h, p.id, "entrada", 1).status_code == 200


def test_solo_superusuario_restaura(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    r = client.post(
        f"{API}/productos/{p.id}/restaurar", headers=normal_user_token_headers
    )
    assert r.status_code == 403


def test_sin_token_no_hay_acceso(client: TestClient) -> None:
    assert client.get(f"{API}/productos/").status_code == 401


def test_cuerpo_grande_se_corta_antes_del_login(client: TestClient) -> None:
    # Sin token: FastAPI leería y parsearía todo el JSON antes de pedir el login
    r = client.post(
        f"{API}/transacciones/",
        content=b"[" + b"1," * 50_000 + b"1]",
        headers={"Content-Type": "application/json"},
    )
    assert r.status_code == 413


def test_listado_de_productos_incluye_stock(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    p = create_random_producto(db)
    mover(client, normal_user_token_headers, p.id, "entrada", 7)
    r = client.get(f"{API}/productos/", headers=normal_user_token_headers)
    assert r.status_code == 200
    por_id = {item["id"]: item for item in r.json()["data"]}
    assert por_id[str(p.id)]["stock"] == 7


def test_cambiar_stock_minimo_abre_y_cierra_alerta(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db, stock_minimo=0)
    mover(client, h, p.id, "entrada", 5)
    r = client.patch(f"{API}/productos/{p.id}", headers=h, json={"stock_minimo": 10})
    assert r.status_code == 200
    assert r.json()["stock"] == 5
    assert len(alertas(client, h, p.id, "activa")) == 1
    client.patch(f"{API}/productos/{p.id}", headers=h, json={"stock_minimo": 2})
    assert alertas(client, h, p.id, "activa") == []


def test_superusuario_gestiona_categorias(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    h = superuser_token_headers
    r = client.post(f"{API}/categorias/", headers=h, json={"nombre": "Lácteos"})
    assert r.status_code == 200
    id = r.json()["id"]
    r = client.patch(
        f"{API}/categorias/{id}", headers=h, json={"nombre": "Lácteos y huevos"}
    )
    assert r.json()["nombre"] == "Lácteos y huevos"
    assert client.delete(f"{API}/categorias/{id}", headers=h).status_code == 200
    assert client.delete(f"{API}/categorias/{id}", headers=h).status_code == 404


def test_desactivar_alerta_caducidad_cierra_sus_alertas(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db, alerta_caducidad=True)
    manana = (crud.hoy() + timedelta(days=1)).isoformat()
    mover(client, h, p.id, "entrada", 5, fecha_vencimiento=manana)
    assert len(alertas(client, h, p.id, "activa")) == 1
    r = client.patch(
        f"{API}/productos/{p.id}", headers=h, json={"alerta_caducidad": False}
    )
    assert r.status_code == 200
    assert alertas(client, h, p.id, "activa") == []


def test_ajuste_no_lleva_fecha_de_vencimiento(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    # Un ajuste corrige un conteo, no es un lote: no puede generar alerta de caducidad
    h = superuser_token_headers
    p = create_random_producto(db, alerta_caducidad=True)
    manana = (crud.hoy() + timedelta(days=1)).isoformat()
    r = mover(client, h, p.id, "entrada", 5, es_ajuste=True, fecha_vencimiento=manana)
    assert r.status_code == 400
    assert stock(client, h, p.id) == 0


def test_solo_una_salida_normal_puede_ser_merma(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db)
    r = mover(client, h, p.id, "entrada", 5, motivo="merma")
    assert r.status_code == 400
    r = mover(client, h, p.id, "entrada", 5)
    assert r.json()["motivo"] == "consumo"
    r = mover(client, h, p.id, "salida", 1, es_ajuste=True, motivo="merma")
    assert r.status_code == 400
    r = mover(client, h, p.id, "salida", 1, motivo="merma")
    assert r.status_code == 200
    assert stock(client, h, p.id) == 4


def precios(
    client: TestClient, headers: dict[str, str], producto_id: uuid.UUID
) -> tuple[int, int]:
    p = client.get(f"{API}/productos/{producto_id}", headers=headers).json()
    return p["precio_unitario"], p["precio_promedio"]


def test_entrada_con_costo_cambia_el_ultimo_precio_y_el_promedio(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    # Cualquier usuario anota el costo, aunque no pueda editar el producto
    h = normal_user_token_headers
    p = create_random_producto(db, precio_unitario=100_000)
    # Sin costo, los precios no cambian
    assert mover(client, h, p.id, "entrada", 10).json()["costo_unitario"] is None
    assert precios(client, h, p.id) == (100_000, 100_000)

    r = mover(client, h, p.id, "entrada", 2, costo_unitario=130_000)
    assert r.json()["costo_unitario"] == 130_000
    # (10 × 100.000 + 2 × 130.000) / 12, no la mitad entre los dos precios
    assert precios(client, h, p.id) == (130_000, 105_000)

    # Una salida no los cambia; la siguiente entrada pesa sobre lo que queda y
    # promedia con el promedio anterior, no con el último precio
    assert mover(client, h, p.id, "salida", 11).status_code == 200
    assert precios(client, h, p.id) == (130_000, 105_000)
    mover(client, h, p.id, "entrada", 1, costo_unitario=105_001)
    # 105.000,5 sube a 105.001, igual que la vista previa del formulario
    assert precios(client, h, p.id) == (105_001, 105_001)


def test_entrada_con_costo_sin_nada_que_promediar_toma_el_costo(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    h = normal_user_token_headers
    # 0 significa «sin precio»: no entra al promedio como si costara $0
    sin_precio = create_random_producto(db)
    mover(client, h, sin_precio.id, "entrada", 10)
    mover(client, h, sin_precio.id, "entrada", 2, costo_unitario=9_000)
    assert precios(client, h, sin_precio.id) == (9_000, 9_000)
    # Sin stock no queda nada del precio anterior
    agotado = create_random_producto(db, precio_unitario=5_000)
    mover(client, h, agotado.id, "entrada", 3, costo_unitario=8_000)
    assert precios(client, h, agotado.id) == (8_000, 8_000)


def test_editar_los_precios_de_un_producto(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    r = client.post(
        f"{API}/productos/",
        headers=h,
        json={
            "nombre": random_lower_string(),
            "precio_unitario": 1_000,
            "categoria_id": str(create_random_categoria(db).id),
        },
    )
    id = uuid.UUID(r.json()["id"])

    def editar(**datos: int) -> tuple[int, int]:
        r = client.patch(f"{API}/productos/{id}", headers=h, json=datos)
        assert r.status_code == 200, r.text
        return precios(client, h, id)

    # El primer precio es también el promedio
    assert precios(client, h, id) == (1_000, 1_000)
    # Cambiar uno no mueve el otro: el promedio solo lo mueven las compras
    assert editar(precio_unitario=1_500) == (1_500, 1_000)
    assert editar(precio_promedio=1_200) == (1_500, 1_200)
    # Sin precio no hay promedio, y al volver a ponerlo empieza de nuevo
    assert editar(precio_unitario=0) == (0, 0)
    assert editar(precio_unitario=2_000, precio_promedio=0) == (2_000, 2_000)
    r = client.patch(f"{API}/productos/{id}", headers=h, json={"precio_promedio": -1})
    assert r.status_code == 422


def test_costo_solo_en_entradas_que_no_son_ajuste(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db, precio_unitario=1_000)
    assert mover(client, h, p.id, "entrada", 5).status_code == 200
    r = mover(client, h, p.id, "salida", 1, costo_unitario=2_000)
    assert r.status_code == 400
    r = mover(client, h, p.id, "entrada", 1, costo_unitario=2_000, es_ajuste=True)
    assert r.status_code == 400
    for costo in (0, -1, 2**31):
        r = mover(client, h, p.id, "entrada", 1, costo_unitario=costo)
        assert r.status_code == 422
    assert stock(client, h, p.id) == 5
    assert precios(client, h, p.id) == (1_000, 1_000)


def test_editar_producto_con_campo_nulo_responde_422(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    h = superuser_token_headers
    p = create_random_producto(db)
    for campo in ("categoria_id", "nombre", "stock_minimo", "precio_unitario"):
        r = client.patch(f"{API}/productos/{p.id}", headers=h, json={campo: None})
        assert r.status_code == 422, (campo, r.json())


def test_renombrar_categoria_a_nulo_responde_422(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    c = create_random_categoria(db)
    r = client.patch(
        f"{API}/categorias/{c.id}",
        headers=superuser_token_headers,
        json={"nombre": None},
    )
    assert r.status_code == 422, r.json()


def test_paginacion_fuera_de_rango_responde_422(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    # Antes Postgres rechazaba el OFFSET o LIMIT negativo y la API daba un 500
    rutas = ("users", "categorias", "productos", "transacciones", "alertas")
    for ruta in rutas:
        for query in ("skip=-1", "limit=0", "limit=1001"):
            r = client.get(f"{API}/{ruta}/?{query}", headers=superuser_token_headers)
            assert r.status_code == 422, (ruta, query)


def test_cuerpo_chunked_grande_se_corta(client: TestClient) -> None:
    # Sin Content-Length el tope se aplica contando los bytes que llegan
    def trozos() -> Iterator[bytes]:
        yield b"["
        for _ in range(100):
            yield b"1," * 500
        yield b"1]"

    r = client.post(
        f"{API}/transacciones/",
        content=trozos(),
        headers={"Content-Type": "application/json"},
    )
    assert "content-length" not in {k.lower() for k in r.request.headers}
    assert r.status_code == 413
