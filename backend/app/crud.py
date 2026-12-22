"""Operaciones sobre la base de datos y reglas de negocio.

Las rutas de api/routes llaman a estas funciones, que también se prueban sin
HTTP en tests/crud. Las funciones de usuarios vienen de la plantilla; desde
StockInsuficiente hacia abajo está el dominio de inventario.
"""

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlmodel import Session, case, col, func, or_, select, update

from app.core.config import settings
from app.core.security import get_password_hash, verify_password
from app.models import (
    Alerta,
    EstadoAlerta,
    Producto,
    TipoAlerta,
    TipoTransaccion,
    Transaccion,
    TransaccionCreate,
    User,
    UserCreate,
    UserUpdate,
    get_datetime_utc,
)


def create_user(*, session: Session, user_create: UserCreate) -> User:
    db_obj = User.model_validate(
        user_create, update={"hashed_password": get_password_hash(user_create.password)}
    )
    session.add(db_obj)
    session.commit()
    session.refresh(db_obj)
    return db_obj


def update_user(*, session: Session, db_user: User, user_in: UserUpdate) -> Any:
    user_data = user_in.model_dump(exclude_unset=True)
    extra_data: dict[str, Any] = {}
    if "password" in user_data:
        password = user_data["password"]
        hashed_password = get_password_hash(password)
        extra_data["hashed_password"] = hashed_password
    # Desactivar cierra sus sesiones: si luego se reactiva, los tokens y enlaces
    # de antes no vuelven a valer
    if user_data.get("is_active") is False:
        extra_data["version_sesion"] = db_user.version_sesion + 1
    db_user.sqlmodel_update(user_data, update=extra_data)
    session.add(db_user)
    session.commit()
    session.refresh(db_user)
    return db_user


def get_user_by_email(*, session: Session, email: str) -> User | None:
    # Pydantic solo pasa a minúsculas el dominio: Ana@x.co y ana@x.co son el mismo
    statement = select(User).where(func.lower(User.email) == email.lower())
    session_user = session.exec(statement).first()
    return session_user


# Hash de relleno para cuando el correo no existe. Es el hash Argon2 de una
# contraseña al azar; verificarlo tarda lo mismo que verificar una real
DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=4$MjQyZWE1MzBjYjJlZTI0Yw$YTU4NGM5ZTZmYjE2NzZlZjY0ZWY3ZGRkY2U2OWFjNjk"


def authenticate(*, session: Session, email: str, password: str) -> User | None:
    db_user = get_user_by_email(session=session, email=email)
    if not db_user:
        # Contra ataques de tiempo: se verifica la contraseña aunque el usuario no
        # exista, así la respuesta tarda lo mismo y no revela qué correos existen
        verify_password(password, DUMMY_HASH)
        return None
    verified, updated_password_hash = verify_password(password, db_user.hashed_password)
    if not verified:
        return None
    if updated_password_hash:
        # Solo si la contraseña no cambió entretanto: si no, se pisaría la nueva
        # con el hash de la vieja. Y entonces no se entra, porque el token iría
        # firmado con la contraseña nueva (security.clave_de)
        session.exec(
            update(User)
            .where(
                col(User.id) == db_user.id,
                col(User.hashed_password) == db_user.hashed_password,
            )
            .values(hashed_password=updated_password_hash)
        )
        session.commit()
        session.refresh(db_user)
        if db_user.hashed_password != updated_password_hash:
            return None
    return db_user


# Se lanza cuando una salida pide más de lo que hay (RN-04). La ruta la convierte
# en un 400 que dice cuánto stock queda.
class StockInsuficiente(Exception):
    def __init__(self, disponible: int) -> None:
        self.disponible = disponible


def _cantidad_con_signo() -> Any:
    """Expresión SQL: +cantidad en las entradas y -cantidad en las salidas.
    Sumarla da el stock."""
    return case(
        (col(Transaccion.tipo) == TipoTransaccion.salida, -col(Transaccion.cantidad)),
        else_=col(Transaccion.cantidad),
    )


def stock_por_producto() -> Any:
    """Subconsulta (producto_id, stock) con el stock de todos los productos a la
    vez. Se une a las consultas de productos para no calcularlo uno por uno. RN-01.
    Los productos sin movimientos no aparecen: quien la usa les da stock 0."""
    return (
        select(
            col(Transaccion.producto_id).label("producto_id"),
            func.sum(_cantidad_con_signo()).label("stock"),
        )
        .group_by(col(Transaccion.producto_id))
        .subquery()
    )


def restante_por_lote(producto_id: uuid.UUID | None = None) -> Any:
    """Subconsulta (transaccion_id, restante): cuánto queda de cada entrada.
    Las salidas no dicen de qué lote salen, así que supone que lo que entró
    primero sale primero: las salidas del producto gastan las entradas en orden
    de llegada. Con ese orden el cálculo de una vez da lo mismo que seguir las
    salidas una a una, porque el stock nunca queda negativo (RN-04). Un ajuste
    que suma cuenta como un lote más y uno que resta, como una salida.
    Con producto_id calcula solo ese producto usando su índice, sin ordenar todo
    el historial al registrar un movimiento.
    shortcut: si usan un lote nuevo antes que uno viejo, la cifra se equivoca;
    solo una salida que elija su lote lo arregla, y añade un paso a cada salida"""
    salidas_stmt: Any = select(
        col(Transaccion.producto_id).label("producto_id"),
        func.sum(Transaccion.cantidad).label("total"),
    ).where(Transaccion.tipo == TipoTransaccion.salida)
    entradas_filtro: list[Any] = [Transaccion.tipo == TipoTransaccion.entrada]
    if producto_id is not None:
        salidas_stmt = salidas_stmt.where(Transaccion.producto_id == producto_id)
        entradas_filtro.append(Transaccion.producto_id == producto_id)
    salidas = salidas_stmt.group_by(col(Transaccion.producto_id)).subquery()
    # Entradas del producto hasta esta, incluida
    acumulado = func.sum(Transaccion.cantidad).over(
        partition_by=col(Transaccion.producto_id),
        order_by=(col(Transaccion.fecha), col(Transaccion.id)),
    )
    restante = func.greatest(
        0,
        func.least(Transaccion.cantidad, acumulado - func.coalesce(salidas.c.total, 0)),
    )
    return (
        select(col(Transaccion.id).label("transaccion_id"), restante.label("restante"))
        .outerjoin(salidas, salidas.c.producto_id == Transaccion.producto_id)
        .where(*entradas_filtro)
        .subquery()
    )


def get_stock(*, session: Session, producto_id: uuid.UUID) -> int:
    """Stock de un producto: entradas menos salidas. 0 si no tiene movimientos."""
    statement = select(func.coalesce(func.sum(_cantidad_con_signo()), 0)).where(
        Transaccion.producto_id == producto_id
    )
    return int(session.exec(statement).one())


def sincronizar_alerta_stock(*, session: Session, producto: Producto) -> None:
    """RN-10/RN-11: mientras stock < stock_minimo hay una sola alerta activa, y se
    cierra cuando el stock se recupera. Se llama después de cada movimiento y al
    crear o editar un producto. Un producto eliminado no tiene alerta: el ajuste
    que lo deja en 0 al eliminarlo la abriría. No hace commit: lo hace quien la
    llama."""
    stock = get_stock(session=session, producto_id=producto.id)
    hace_falta = stock < producto.stock_minimo and producto.eliminado_en is None
    activa = session.exec(
        select(Alerta).where(
            Alerta.producto_id == producto.id,
            Alerta.tipo == TipoAlerta.stock_minimo,
            Alerta.estado == EstadoAlerta.activa,
        )
    ).first()
    if hace_falta and not activa:
        session.add(
            Alerta(
                tipo=TipoAlerta.stock_minimo,
                producto_id=producto.id,
                mensaje=f"{producto.nombre}: quedan {stock} {producto.unidad} "
                f"(mínimo {producto.stock_minimo})",
            )
        )
    elif not hace_falta and activa:
        activa.estado = EstadoAlerta.cerrada
        activa.fecha_cierre = get_datetime_utc()
        session.add(activa)


# Colombia no cambia de hora en el año (UTC-5): un desfase fijo no depende de que
# el servidor tenga la base de zonas horarias.
# shortcut: zona fija de la pastelería; si la app se usa en otro país, pasarla a
# settings
COLOMBIA = timezone(timedelta(hours=-5))


def hoy() -> date:
    """El día de hoy en la pastelería. En UTC, a las 19:00 de Bogotá ya es el
    día siguiente."""
    return datetime.now(COLOMBIA).date()


# Último día (hora de Colombia) en que esta réplica revisó caducidades al abrir
# GET /alertas. Las rutas que crean o cambian lotes ya llaman a
# sincronizar_alertas_caducidad en su propia transacción; sin movimientos, solo
# el cambio de fecha puede abrir alertas nuevas.
_dia_caducidad: date | None = None


def limpiar_cache_caducidad() -> None:
    global _dia_caducidad
    _dia_caducidad = None


def sincronizar_alertas_caducidad(
    *, session: Session, producto_id: uuid.UUID | None = None
) -> bool:
    """RF-023: crea una alerta por cada lote (entrada) que vence en
    DIAS_AVISO_CADUCIDAD días o menos, si el producto tiene alerta_caducidad y
    al lote le queda algo (restante_por_lote). También cierra las alertas de
    los lotes que se gastaron o de los productos a los que se les quitó
    alerta_caducidad. No las cierra al pasar la fecha, porque un lote vencido
    con stock es justo lo que hay que revisar.

    No hay una tarea programada que revise las fechas cada día. Esta función
    corre una vez al día en GET /alertas (sincronizar_caducidad_diaria) y
    después de cada movimiento o cambio de producto. Sin producto_id revisa
    todos los productos. No hace commit; devuelve True si abrió o cerró alguna
    alerta."""
    restante = restante_por_lote(producto_id)
    limite = hoy() + timedelta(days=settings.DIAS_AVISO_CADUCIDAD)
    # Lotes que ya tienen alerta, activa o cerrada, para que una alerta
    # descartada no vuelva a salir
    avisados = select(Alerta.transaccion_id).where(
        col(Alerta.transaccion_id).is_not(None)
    )
    if producto_id:
        avisados = avisados.where(Alerta.producto_id == producto_id)
    # Lotes que necesitan una alerta nueva. Un lote gastado se queda en 0 aunque
    # entre stock nuevo, porque las salidas gastan primero lo más viejo
    lotes = (
        select(Transaccion, Producto)
        .join(Producto)
        .join(restante, restante.c.transaccion_id == Transaccion.id)
        .where(
            Transaccion.tipo == TipoTransaccion.entrada,
            col(Transaccion.fecha_vencimiento) <= limite,
            col(Producto.alerta_caducidad),
            restante.c.restante > 0,
            col(Transaccion.id).not_in(avisados),
        )
    )
    # Alertas activas de lotes que se gastaron o de productos que ya no
    # controlan la caducidad
    agotadas = (
        select(Alerta)
        .join(Producto, col(Producto.id) == Alerta.producto_id)
        .join(restante, restante.c.transaccion_id == Alerta.transaccion_id)
        .where(
            Alerta.tipo == TipoAlerta.caducidad,
            Alerta.estado == EstadoAlerta.activa,
            or_(restante.c.restante <= 0, col(Producto.alerta_caducidad).is_(False)),
        )
    )
    if producto_id:
        lotes = lotes.where(Transaccion.producto_id == producto_id)
        agotadas = agotadas.where(Alerta.producto_id == producto_id)
    # shortcut: dos GET /alertas simultáneos pueden insertar dos veces la alerta
    # del mismo lote; un índice único en alerta.transaccion_id lo arregla, pero
    # necesita una migración
    nuevos = session.exec(lotes).all()
    for lote, producto in nuevos:
        session.add(
            Alerta(
                tipo=TipoAlerta.caducidad,
                producto_id=producto.id,
                transaccion_id=lote.id,
                mensaje=f"{producto.nombre}: un lote de {lote.cantidad} "
                f"{producto.unidad} vence el {lote.fecha_vencimiento}",
            )
        )
    cerradas = session.exec(agotadas).all()
    for alerta in cerradas:
        alerta.estado = EstadoAlerta.cerrada
        alerta.fecha_cierre = get_datetime_utc()
        session.add(alerta)
    return bool(nuevos or cerradas)


def sincronizar_caducidad_diaria(*, session: Session) -> None:
    """Sincroniza las alertas de caducidad como mucho una vez por día local.
    Solo hace commit si hubo cambios, evitando devolver la conexión al pool y
    pagar un COMMIT + pool_pre_ping extra en cada lectura del dashboard."""
    global _dia_caducidad
    dia = hoy()
    if _dia_caducidad == dia:
        return
    if sincronizar_alertas_caducidad(session=session):
        session.commit()
    _dia_caducidad = dia


def registrar_transaccion(
    *,
    session: Session,
    producto: Producto,
    transaccion_in: TransaccionCreate,
    usuario_id: uuid.UUID,
) -> Transaccion:
    """Registra una entrada o salida y actualiza los precios y las alertas en una
    sola transacción de base de datos. Lanza StockInsuficiente si una
    salida supera el stock (RN-04)."""
    # RNF-010: bloquea la fila del producto (SELECT ... FOR UPDATE) hasta el
    # commit. Si dos personas sacan a la vez los últimos 5 bultos, la segunda
    # espera a que termine la primera y lee el stock ya descontado, así el stock
    # no queda negativo. Lo prueba tests/crud/test_transaccion.py.
    session.refresh(producto, with_for_update=True)
    if transaccion_in.tipo == TipoTransaccion.salida:
        disponible = get_stock(session=session, producto_id=producto.id)
        if transaccion_in.cantidad > disponible:  # RN-04
            session.rollback()  # libera el bloqueo
            raise StockInsuficiente(disponible)
    costo = transaccion_in.costo_unitario
    if costo is not None:
        # Promedio ponderado: 10 bultos a $100.000 y 2 a $130.000 dan $105.000, así
        # promedio × stock es lo que se pagó. Sin promedio anterior no hay nada que
        # promediar. +0.5 redondea como Math.round, el de la vista previa
        cantidad = transaccion_in.cantidad
        antes = get_stock(session=session, producto_id=producto.id)
        total = antes * producto.precio_promedio + cantidad * costo
        producto.precio_promedio = (
            int(total / (antes + cantidad) + 0.5) if producto.precio_promedio else costo
        )
        producto.precio_unitario = costo
    transaccion = Transaccion.model_validate(
        transaccion_in, update={"usuario_id": usuario_id}
    )
    session.add(transaccion)
    # flush envía el INSERT sin confirmarlo, para que el stock que calculan las
    # alertas ya incluya este movimiento
    session.flush()
    sincronizar_alerta_stock(session=session, producto=producto)
    sincronizar_alertas_caducidad(session=session, producto_id=producto.id)
    session.commit()
    session.refresh(transaccion)
    return transaccion
