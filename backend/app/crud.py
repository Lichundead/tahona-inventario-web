"""Operaciones sobre la base de datos y reglas de negocio.

Las rutas de api/routes llaman a estas funciones, que también se prueban sin
HTTP en tests/crud. Las funciones de usuarios vienen de la plantilla; desde
StockInsuficiente hacia abajo está el dominio de inventario.
"""

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlmodel import Session, case, col, func, or_, select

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
    extra_data = {}
    if "password" in user_data:
        password = user_data["password"]
        hashed_password = get_password_hash(password)
        extra_data["hashed_password"] = hashed_password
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
        db_user.hashed_password = updated_password_hash
        session.add(db_user)
        session.commit()
        session.refresh(db_user)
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


def get_stock(*, session: Session, producto_id: uuid.UUID) -> int:
    """Stock de un producto: entradas menos salidas. 0 si no tiene movimientos."""
    statement = select(func.coalesce(func.sum(_cantidad_con_signo()), 0)).where(
        Transaccion.producto_id == producto_id
    )
    return int(session.exec(statement).one())


def sincronizar_alerta_stock(*, session: Session, producto: Producto) -> None:
    """RN-10/RN-11: mientras stock < stock_minimo hay una sola alerta activa, y se
    cierra cuando el stock se recupera. Se llama después de cada movimiento y al
    crear o editar un producto. No hace commit: lo hace quien la llama."""
    stock = get_stock(session=session, producto_id=producto.id)
    activa = session.exec(
        select(Alerta).where(
            Alerta.producto_id == producto.id,
            Alerta.tipo == TipoAlerta.stock_minimo,
            Alerta.estado == EstadoAlerta.activa,
        )
    ).first()
    if stock < producto.stock_minimo and not activa:
        session.add(
            Alerta(
                tipo=TipoAlerta.stock_minimo,
                producto_id=producto.id,
                mensaje=f"{producto.nombre}: quedan {stock} {producto.unidad} "
                f"(mínimo {producto.stock_minimo})",
            )
        )
    elif stock >= producto.stock_minimo and activa:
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


def sincronizar_alertas_caducidad(
    *, session: Session, producto_id: uuid.UUID | None = None
) -> None:
    """RF-023: crea una alerta por cada lote (entrada) que vence en
    DIAS_AVISO_CADUCIDAD días o menos, si el producto tiene alerta_caducidad y
    stock > 0. También cierra las alertas de caducidad de los productos que se
    quedaron sin stock o a los que se les quitó alerta_caducidad. No las cierra
    al pasar la fecha, porque un lote vencido con stock es justo lo que hay que
    revisar.

    No hay una tarea programada que revise las fechas cada día. Esta función
    corre en GET /alertas (al abrir el dashboard) y después de cada movimiento.
    Sin producto_id revisa todos los productos. No hace commit.

    El sistema no sabe qué lote consumió cada salida, así que usa el stock
    total del producto, no el del lote. Lo único seguro es que, si el stock
    llega a 0, los lotes anteriores ya no existen: esos no vuelven a avisar."""
    stock = stock_por_producto()
    limite = hoy() + timedelta(days=settings.DIAS_AVISO_CADUCIDAD)
    # Lotes que ya tienen alerta, activa o cerrada, para que una alerta
    # descartada no vuelva a salir
    avisados = select(Alerta.transaccion_id).where(
        col(Alerta.transaccion_id).is_not(None)
    )
    # Lotes que necesitan una alerta nueva
    lotes = (
        select(Transaccion, Producto)
        .join(Producto)
        .join(stock, stock.c.producto_id == Producto.id)
        .where(
            Transaccion.tipo == TipoTransaccion.entrada,
            col(Transaccion.fecha_vencimiento) <= limite,
            col(Producto.alerta_caducidad),
            stock.c.stock > 0,
            col(Transaccion.id).not_in(avisados),
        )
    )
    # Alertas activas de productos que se quedaron sin stock o que ya no
    # controlan la caducidad
    agotadas = (
        select(Alerta)
        .join(Producto, col(Producto.id) == Alerta.producto_id)
        .join(stock, stock.c.producto_id == Alerta.producto_id)
        .where(
            Alerta.tipo == TipoAlerta.caducidad,
            Alerta.estado == EstadoAlerta.activa,
            or_(stock.c.stock <= 0, col(Producto.alerta_caducidad).is_(False)),
        )
    )
    if producto_id:
        lotes = lotes.where(Transaccion.producto_id == producto_id)
        agotadas = agotadas.where(Alerta.producto_id == producto_id)
    # Con el stock a 0, todos los lotes que entraron antes ya se gastaron, aunque
    # no hayan llegado a avisar. Se marcan con una alerta ya cerrada: sin ella,
    # cuando el producto vuelve a tener stock, el lote saldría como vencido. Solo
    # tras un movimiento (con producto_id), que es lo único que baja el stock
    if producto_id and get_stock(session=session, producto_id=producto_id) <= 0:
        gastados = session.exec(
            select(Transaccion, Producto)
            .join(Producto)
            .where(
                Transaccion.producto_id == producto_id,
                Transaccion.tipo == TipoTransaccion.entrada,
                col(Transaccion.fecha_vencimiento).is_not(None),
                col(Transaccion.id).not_in(avisados),
            )
        ).all()
        for lote, producto in gastados:
            session.add(
                Alerta(
                    tipo=TipoAlerta.caducidad,
                    estado=EstadoAlerta.cerrada,
                    fecha_cierre=get_datetime_utc(),
                    producto_id=producto.id,
                    transaccion_id=lote.id,
                    mensaje=f"{producto.nombre}: el lote de {lote.cantidad} "
                    f"{producto.unidad} se gastó antes de avisar",
                )
            )
    # shortcut: dos GET /alertas simultáneos pueden insertar dos veces la alerta
    # del mismo lote; un índice único en alerta.transaccion_id lo arregla, pero
    # necesita una migración
    for lote, producto in session.exec(lotes).all():
        session.add(
            Alerta(
                tipo=TipoAlerta.caducidad,
                producto_id=producto.id,
                transaccion_id=lote.id,
                mensaje=f"{producto.nombre}: un lote de {lote.cantidad} "
                f"{producto.unidad} vence el {lote.fecha_vencimiento}",
            )
        )
    for alerta in session.exec(agotadas).all():
        alerta.estado = EstadoAlerta.cerrada
        alerta.fecha_cierre = get_datetime_utc()
        session.add(alerta)


def registrar_transaccion(
    *,
    session: Session,
    producto: Producto,
    transaccion_in: TransaccionCreate,
    usuario_id: uuid.UUID,
) -> Transaccion:
    """Registra una entrada o salida y actualiza las alertas en una sola
    transacción de base de datos. Lanza StockInsuficiente si una salida supera
    el stock (RN-04)."""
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
