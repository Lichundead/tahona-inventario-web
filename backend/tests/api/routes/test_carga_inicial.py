from datetime import date
from io import BytesIO
from typing import Any

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlmodel import Session, col, select

from app import carga_inicial
from app.core.config import settings
from app.models import Producto
from tests.utils.inventario import create_random_categoria, create_random_producto
from tests.utils.utils import random_lower_string

URL = f"{settings.API_V1_STR}/productos/carga-inicial"


def plantilla(productos: list[tuple[Any, ...]], lotes: list[tuple[Any, ...]]) -> bytes:
    libro = Workbook()
    hoja = libro.active
    assert hoja
    hoja.title = "Productos"
    hoja.append(["Nombre *", "Categoría *", "Unidad *", "Stock mínimo", "Caducidad"])
    for fila in productos:
        hoja.append(fila)
    lotes_hoja = libro.create_sheet("Stock inicial")
    lotes_hoja.append(["Producto *", "Cantidad *", "Fecha", "Nota"])
    for fila in lotes:
        lotes_hoja.append(fila)
    salida = BytesIO()
    libro.save(salida)
    return salida.getvalue()


def subir(
    client: TestClient, headers: dict[str, str], archivo: bytes, confirmar: bool
) -> dict[str, Any]:
    r = client.post(
        URL,
        headers=headers,
        params={"confirmar": confirmar},
        files={"archivo": ("carga.xlsx", archivo)},
    )
    assert r.status_code == 200
    return r.json()


def test_revisar_no_guarda_y_confirmar_carga_todo(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    harina, bolsas = random_lower_string(), random_lower_string()
    categoria = random_lower_string()
    archivo = plantilla(
        [
            (harina, categoria, "bulto", 20, "Sí"),
            (bolsas, categoria, "paquete", None, "No"),
        ],
        [
            (harina, 8, date(2027, 3, 1), "Lote A"),
            (harina, 4, "2027-04-15", None),
            (bolsas, 15, None, None),
        ],
    )

    resumen = subir(client, superuser_token_headers, archivo, confirmar=False)
    assert resumen == {
        "categorias_nuevas": 1,
        "productos": 2,
        "lotes": 3,
        "errores": [],
        "guardado": False,
    }
    assert not db.exec(select(Producto).where(Producto.nombre == harina)).first()

    resumen = subir(client, superuser_token_headers, archivo, confirmar=True)
    assert resumen["guardado"] is True
    r = client.get(
        f"{settings.API_V1_STR}/productos/",
        headers=superuser_token_headers,
        params={"limit": 1000},
    )
    stock = {p["nombre"]: p["stock"] for p in r.json()["data"]}
    assert stock[harina] == 12 and stock[bolsas] == 15
    # 12 < 20: queda abierta la alerta de stock mínimo
    alertas = client.get(
        f"{settings.API_V1_STR}/alertas/",
        headers=superuser_token_headers,
        params={"limit": 1000},
    )
    assert any(harina in a["mensaje"] for a in alertas.json()["data"])

    # Subirla otra vez no duplica nada
    resumen = subir(client, superuser_token_headers, archivo, confirmar=True)
    assert resumen["guardado"] is False
    assert f"Productos, fila 2: «{harina}» ya existe en la app" in resumen["errores"]


def test_con_errores_no_guarda_nada(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    bueno, existente = random_lower_string(), create_random_producto(db).nombre
    archivo = plantilla(
        [
            (bueno, "Harinas", "bulto", 0, "Sí"),
            (bueno, "Harinas", "bulto", 0, "Sí"),
            (existente, "Harinas", "bulto", -1, "tal vez"),
            ("", "", "", None, "No"),
        ],
        [
            (bueno, 5, None, None),
            (bueno, 2.5, "mañana", None),
            ("fantasma", 3, None, None),
        ],
    )
    resumen = subir(client, superuser_token_headers, archivo, confirmar=True)
    assert resumen["guardado"] is False
    assert resumen["errores"] == [
        f"Productos, fila 3: «{bueno}» está repetido",
        f"Productos, fila 4: «{existente}» ya existe en la app; el stock mínimo debe "
        "ser un entero de 0 o más; «Controla caducidad» debe ser Sí o No",
        "Productos, fila 5: falta el nombre; falta la categoría; falta la unidad",
        "Stock inicial, fila 2: falta la fecha de vencimiento",
        "Stock inicial, fila 3: la cantidad debe ser un entero mayor que 0; la fecha "
        "de vencimiento no es válida (usa AAAA-MM-DD)",
        "Stock inicial, fila 4: «fantasma» no está en la hoja Productos",
    ]
    assert not db.exec(select(Producto).where(Producto.nombre == bueno)).first()


def test_precio_unitario(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    con, sin = random_lower_string(), random_lower_string()
    # F y G las calcula la plantilla; el precio va en H. Sin H (plantilla vieja) es 0
    archivo = plantilla(
        [(con, "c", "bulto", 0, "No", None, None, 141511), (sin, "c", "u", 0, "No")],
        [],
    )
    assert subir(client, superuser_token_headers, archivo, True)["guardado"] is True
    precios = {
        p.nombre: (p.precio_unitario, p.precio_promedio)
        for p in db.exec(select(Producto).where(col(Producto.nombre).in_([con, sin])))
    }
    assert precios == {con: (141511, 141511), sin: (0, 0)}

    malo = plantilla(
        [(random_lower_string(), "c", "u", 0, "No", 1, "OK", 141511.3)], []
    )
    assert subir(client, superuser_token_headers, malo, True)["errores"] == [
        "Productos, fila 2: el precio debe ser un entero de 0 o más, sin centavos"
    ]


def test_categoria_sin_distinguir_mayusculas(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    existente = create_random_categoria(db).nombre
    nueva = random_lower_string()
    archivo = plantilla(
        [
            (random_lower_string(), existente.upper(), "bulto", 0, "No"),
            (random_lower_string(), nueva, "bulto", 0, "No"),
            (random_lower_string(), nueva.upper(), "bulto", 0, "No"),
        ],
        [],
    )
    resumen = subir(client, superuser_token_headers, archivo, confirmar=False)
    assert resumen["errores"] == [] and resumen["categorias_nuevas"] == 1


def test_archivo_grande_se_corta_antes_de_leerlo(client: TestClient) -> None:
    # Sin login: el tope va antes de leer el cuerpo y antes de la autenticación
    r = client.post(URL, files={"archivo": ("carga.xlsx", b"0" * 6 * 1024 * 1024)})
    assert r.status_code == 413


def test_archivo_demasiado_grande(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(carga_inicial, "MAX_FILAS", 2)
    filas = [(random_lower_string(), "c", "u", 0, "No") for _ in range(3)]
    resumen = subir(client, superuser_token_headers, plantilla(filas, []), True)
    assert resumen["errores"] == [
        "La hoja «Productos» pasa de 2 filas: divide la carga en varios archivos"
    ]
    # Un zip que se descomprime en más de MAX_XML no llega a abrirse
    monkeypatch.setattr(carga_inicial, "MAX_XML", 1000)
    resumen = subir(client, superuser_token_headers, plantilla([], []), True)
    assert resumen["errores"] == [carga_inicial.DEMASIADO]


def test_archivo_que_no_es_la_plantilla(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    resumen = subir(client, superuser_token_headers, b"no soy un excel", confirmar=True)
    assert resumen["errores"] == ["El archivo no es un Excel (.xlsx) válido"]


def test_solo_superusuario(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    r = client.post(
        URL,
        headers=normal_user_token_headers,
        files={"archivo": ("carga.xlsx", plantilla([], []))},
    )
    assert r.status_code == 403


def test_sin_superusuario_la_plantilla_tiene_el_tope_normal(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    # El tope de 5 MB solo vale con token de superusuario: sin él, 64 KB
    archivo = {"archivo": ("carga.xlsx", b"0" * 1024 * 1024)}
    assert client.post(URL, files=archivo).status_code == 413
    r = client.post(URL, headers=normal_user_token_headers, files=archivo)
    assert r.status_code == 413
    r = client.post(URL, headers={"Authorization": "Bearer basura"}, files=archivo)
    assert r.status_code == 413


def test_superusuario_sube_plantilla_de_mas_de_64_kb(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    # 1 MB pasa el tope; el archivo no es un Excel válido, así que lo rechaza
    # la ruta, no el tope
    r = client.post(
        URL,
        headers=superuser_token_headers,
        params={"confirmar": False},
        files={"archivo": ("carga.xlsx", b"0" * 1024 * 1024)},
    )
    assert r.status_code != 413
