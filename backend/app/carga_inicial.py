"""Carga inicial del catálogo desde la plantilla de Excel
(frontend/public/assets/plantilla_carga_inicial.xlsx).

Lee las hojas «Productos» y «Stock inicial» y valida todas las filas. Si no hay
errores y confirmar=True, crea las categorías que falten, los productos y una
entrada por cada lote en una sola transacción: se guarda todo o nada.
"""

import uuid
from datetime import date, datetime
from io import BytesIO
from typing import Any

from openpyxl import load_workbook
from sqlmodel import Session, select

from app import crud
from app.models import (
    CargaInicialResumen,
    Categoria,
    Producto,
    TipoTransaccion,
    Transaccion,
)

CADUCIDAD = {"sí": True, "si": True, "no": False}


def _texto(v: Any) -> str:
    return "" if v is None else str(v).strip()


def _entero(v: Any) -> int | None:
    """El valor como entero, o None si no es un número entero."""
    if isinstance(v, bool):
        return None
    if isinstance(v, int):
        return v
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, str) and v.strip().lstrip("-").isdigit():
        return int(v.strip())
    return None


def _fecha(v: Any) -> date | None:
    """Excel da las fechas como datetime; si la escribieron como texto, se acepta
    AAAA-MM-DD. Lanza ValueError si no es una fecha."""
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return date.fromisoformat(_texto(v)) if _texto(v) else None


def _filas(hoja: Any, columnas: int) -> Any:
    """(número de fila, valores) de las filas con algún dato, sin el encabezado."""
    for fila, valores in enumerate(
        hoja.iter_rows(min_row=2, max_col=columnas, values_only=True), start=2
    ):
        valores = (list(valores) + [None] * columnas)[:columnas]
        if any(_texto(v) for v in valores):
            yield fila, valores


def cargar(
    *, session: Session, contenido: bytes, usuario_id: uuid.UUID, confirmar: bool
) -> CargaInicialResumen:
    try:
        libro = load_workbook(BytesIO(contenido), read_only=True, data_only=True)
    except (
        Exception
    ):  # el archivo viene del usuario: cualquier fallo es "no es un Excel"
        return CargaInicialResumen(errores=["El archivo no es un Excel (.xlsx) válido"])
    faltan = [h for h in ("Productos", "Stock inicial") if h not in libro.sheetnames]
    if faltan:
        return CargaInicialResumen(
            errores=[f"No es la plantilla: falta la hoja «{h}»" for h in faltan]
        )

    errores: list[str] = []
    existentes = set(session.exec(select(Producto.nombre)).all())
    categorias = {c.nombre: c for c in session.exec(select(Categoria)).all()}
    nuevas: dict[str, Categoria] = {}
    productos: dict[str, Producto] = {}
    vistos: set[str] = (
        set()
    )  # también los que tienen errores, para no repetirlos en los lotes

    for fila, (nombre, categoria, unidad, minimo, caducidad) in _filas(
        libro["Productos"], 5
    ):
        nombre, categoria, unidad = _texto(nombre), _texto(categoria), _texto(unidad)
        stock_minimo = 0 if _texto(minimo) == "" else _entero(minimo)
        alerta = CADUCIDAD.get(_texto(caducidad).lower())
        problemas = []
        if not nombre:
            problemas.append("falta el nombre")
        elif len(nombre) > 255:
            problemas.append("el nombre pasa de 255 caracteres")
        elif nombre in vistos:
            problemas.append(f"«{nombre}» está repetido")
        elif nombre in existentes:
            problemas.append(f"«{nombre}» ya existe en la app")
        if not categoria:
            problemas.append("falta la categoría")
        elif len(categoria) > 100:
            problemas.append("la categoría pasa de 100 caracteres")
        if not unidad:
            problemas.append("falta la unidad")
        elif len(unidad) > 50:
            problemas.append("la unidad pasa de 50 caracteres")
        if stock_minimo is None or stock_minimo < 0:
            problemas.append("el stock mínimo debe ser un entero de 0 o más")
        if alerta is None:
            problemas.append("«Controla caducidad» debe ser Sí o No")
        vistos.add(nombre)
        if problemas:
            errores.append(f"Productos, fila {fila}: {'; '.join(problemas)}")
            continue
        assert stock_minimo is not None and alerta is not None  # validados arriba
        cat = categorias.get(categoria) or nuevas.setdefault(
            categoria, Categoria(nombre=categoria)
        )
        productos[nombre] = Producto(
            nombre=nombre,
            unidad=unidad,
            stock_minimo=stock_minimo,
            alerta_caducidad=alerta,
            categoria_id=cat.id,
        )

    lotes: list[Transaccion] = []
    for fila, (nombre, cantidad, vence, nota) in _filas(libro["Stock inicial"], 4):
        nombre, nota = _texto(nombre), _texto(nota)
        n = _entero(cantidad)
        problemas = []
        if not nombre:
            problemas.append("falta el producto")
        elif nombre not in vistos:
            problemas.append(f"«{nombre}» no está en la hoja Productos")
        if n is None or n <= 0:
            problemas.append("la cantidad debe ser un entero mayor que 0")
        try:
            fecha = _fecha(vence)
        except ValueError:
            fecha = None
            problemas.append("la fecha de vencimiento no es válida (usa AAAA-MM-DD)")
        producto = productos.get(nombre)
        if producto and producto.alerta_caducidad and fecha is None and not problemas:
            problemas.append("falta la fecha de vencimiento")
        if len(nota) > 255:
            problemas.append("la nota pasa de 255 caracteres")
        if problemas:
            errores.append(f"Stock inicial, fila {fila}: {'; '.join(problemas)}")
        elif producto and n:  # si el producto tuvo errores, ya se avisó en su fila
            lotes.append(
                Transaccion(
                    tipo=TipoTransaccion.entrada,
                    cantidad=n,
                    fecha_vencimiento=fecha,
                    nota=nota or "Carga inicial",
                    producto_id=producto.id,
                    usuario_id=usuario_id,
                )
            )

    if not productos and not errores:
        errores.append("La hoja Productos está vacía")
    resumen = CargaInicialResumen(
        categorias_nuevas=len(nuevas),
        productos=len(productos),
        lotes=len(lotes),
        errores=errores,
    )
    if errores or not confirmar:
        return resumen

    # Por pasos, para que cada INSERT encuentre ya la fila a la que apunta
    for grupo in (nuevas.values(), productos.values(), lotes):
        session.add_all(grupo)
        session.flush()
    for producto in productos.values():
        crud.sincronizar_alerta_stock(session=session, producto=producto)
    crud.sincronizar_alertas_caducidad(session=session)
    session.commit()
    resumen.guardado = True
    return resumen
