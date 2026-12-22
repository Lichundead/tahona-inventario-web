"""Modelos de datos de la aplicación.

Cada entidad se reparte en varias clases que heredan de una base común:
- XBase: los campos compartidos.
- X (con table=True): la tabla de PostgreSQL.
- XCreate y XUpdate: lo que la API acepta al crear o editar. En XUpdate todos
  los campos son opcionales, así solo cambia lo que se envía.
- XPublic: lo que la API devuelve.

User viene de la plantilla full-stack-fastapi-template. Categoria, Producto,
Transaccion y Alerta son el dominio de inventario de Tahona.
"""

import uuid
from datetime import UTC, date, datetime
from enum import StrEnum

from pydantic import EmailStr
from sqlalchemy import CheckConstraint
from sqlmodel import Field, SQLModel


def get_datetime_utc() -> datetime:
    return datetime.now(UTC)


# Campos comunes del usuario
class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True, max_length=255)
    is_active: bool = True
    is_superuser: bool = False
    full_name: str | None = Field(default=None, max_length=255)


# Lo que la API recibe al crear un usuario
class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=128)


# Lo que la API recibe al editar un usuario; todos los campos son opcionales
class UserUpdate(SQLModel):
    email: EmailStr | None = Field(default=None, max_length=255)
    is_active: bool | None = None
    is_superuser: bool | None = None
    full_name: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserUpdateMe(SQLModel):
    full_name: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)
    # Solo se pide para cambiar el correo (ver users.update_user_me)
    current_password: str | None = Field(default=None, max_length=128)


class UpdatePassword(SQLModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


# Tabla de la base de datos; su nombre sale del nombre de la clase
class User(UserBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    hashed_password: str
    created_at: datetime | None = Field(default_factory=get_datetime_utc)
    # Entra en la clave de sus tokens (security.clave_de): al cerrar sesión o al
    # desactivar al usuario sube, y los tokens y enlaces anteriores dejan de valer
    version_sesion: int = 0

    # Cómo se muestra quién registró un movimiento: el nombre lo cambia cada
    # usuario a su gusto y puede repetirse; el correo es único y solo lo cambia
    # su dueño con la contraseña
    @property
    def autor(self) -> str:
        return f"{self.full_name} ({self.email})" if self.full_name else self.email


# Lo que la API devuelve; el id siempre va incluido
class UserPublic(UserBase):
    id: uuid.UUID
    created_at: datetime | None = None


class UsersPublic(SQLModel):
    data: list[UserPublic]
    count: int


# Categoría: agrupa productos (por ejemplo, Lácteos o Harinas). El nombre es único.
class CategoriaBase(SQLModel):
    nombre: str = Field(unique=True, min_length=1, max_length=100)


class CategoriaCreate(CategoriaBase):
    pass


class CategoriaUpdate(SQLModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=100)


class Categoria(CategoriaBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime | None = Field(default_factory=get_datetime_utc)


class CategoriaPublic(CategoriaBase):
    id: uuid.UUID


class CategoriasPublic(SQLModel):
    data: list[CategoriaPublic]
    count: int


# Producto. RN-01/RN-02: no hay columna de stock. El stock se calcula sumando las
# entradas y restando las salidas (crud.stock_por_producto), así nunca se
# desincroniza del historial de movimientos. Solo se guarda stock_minimo.
class ProductoBase(SQLModel):
    nombre: str = Field(unique=True, index=True, min_length=1, max_length=255)
    # Unidad en la que se cuenta, siempre en números enteros (RN-03):
    # "bulto", "botella", "unidad"
    unidad: str = Field(default="unidad", min_length=1, max_length=50)
    stock_minimo: int = Field(default=0, ge=0)
    # Último costo de una unidad, en pesos colombianos sin centavos; 0 es «sin
    # precio». Lo cambian cada entrada con costo (crud.registrar_transaccion) y la
    # administración. El valor en bodega (precio_unitario × stock) lo calcula el
    # frontend
    precio_unitario: int = Field(default=0, ge=0)
    # Si es True, cada entrada exige fecha_vencimiento y el lote puede generar
    # una alerta de caducidad (RF-023)
    alerta_caducidad: bool = True
    # RESTRICT: PostgreSQL no deja borrar una categoría con productos (RN-08)
    categoria_id: uuid.UUID = Field(foreign_key="categoria.id", ondelete="RESTRICT")


class ProductoCreate(ProductoBase):
    pass


class ProductoUpdate(SQLModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=255)
    unidad: str | None = Field(default=None, min_length=1, max_length=50)
    stock_minimo: int | None = Field(default=None, ge=0)
    precio_unitario: int | None = Field(default=None, ge=0)
    precio_promedio: int | None = Field(default=None, ge=0)
    alerta_caducidad: bool | None = None
    categoria_id: uuid.UUID | None = None


class Producto(ProductoBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime | None = Field(default_factory=get_datetime_utc)
    # Promedio de lo que costó cada unidad, según la cantidad de cada entrada. Es
    # 0 solo si precio_unitario también lo es
    precio_promedio: int = 0
    # Un producto con movimientos no se borra (RN-07): se marca como eliminado.
    # Sale del catálogo y no admite movimientos, pero su historial sigue en
    # informes. Con None está activo
    eliminado_en: datetime | None = None


class ProductoPublic(ProductoBase):
    id: uuid.UUID
    precio_promedio: int
    created_at: datetime | None = None
    eliminado_en: datetime | None = None
    # No es una columna: la ruta lo calcula y lo añade a la respuesta
    stock: int = 0


class ProductosPublic(SQLModel):
    data: list[ProductoPublic]
    count: int


# Resultado de la carga inicial desde la plantilla de Excel. Si hay errores no
# se guarda nada
class CargaInicialResumen(SQLModel):
    categorias_nuevas: int = 0
    productos: int = 0
    lotes: int = 0
    errores: list[str] = []
    guardado: bool = False


# Transacción: una entrada o una salida de stock. RN-06: nunca se edita ni se
# borra. Para corregir un error se registra otra transacción con es_ajuste=True,
# que solo puede hacer el superusuario (CU-10).
class TipoTransaccion(StrEnum):
    entrada = "entrada"
    salida = "salida"


# Por qué sale el stock: consumo (uso normal) o merma (se bota, por ejemplo un
# lote vencido). Las entradas y los ajustes siempre son consumo
class MotivoSalida(StrEnum):
    consumo = "consumo"
    merma = "merma"


class TransaccionBase(SQLModel):
    tipo: TipoTransaccion
    # RN-03: entera y positiva. El tipo dice si suma o resta
    cantidad: int = Field(gt=0)
    # Corrección después de un conteo físico, no un movimiento real
    es_ajuste: bool = False
    # Vencimiento del lote. Obligatoria en las entradas de productos con
    # alerta_caducidad; las salidas no la llevan (lo valida routes/transacciones.py)
    fecha_vencimiento: date | None = None
    # Lo que costó cada unidad de esta entrada, en pesos sin centavos. Opcional:
    # sin él, los precios del producto no cambian. El tope es el de INTEGER
    costo_unitario: int | None = Field(default=None, gt=0, le=2**31 - 1)
    nota: str | None = Field(default=None, max_length=255)
    motivo: MotivoSalida = MotivoSalida.consumo
    # RESTRICT: no se puede borrar un producto con movimientos (RN-07). El índice
    # es para calcular el stock de un producto sin recorrer todo el historial
    producto_id: uuid.UUID = Field(
        foreign_key="producto.id", ondelete="RESTRICT", index=True
    )


class TransaccionCreate(TransaccionBase):
    pass


class Transaccion(TransaccionBase, table=True):
    # La base de datos también rechaza cantidades <= 0, por si algo salta la API
    __table_args__ = (CheckConstraint("cantidad > 0", name="cantidad_positiva"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    # La pone el servidor al registrar, en UTC; el usuario no la elige
    fecha: datetime = Field(default_factory=get_datetime_utc, index=True)
    # Quién registró el movimiento
    usuario_id: uuid.UUID = Field(foreign_key="user.id", ondelete="RESTRICT")


class TransaccionPublic(TransaccionBase):
    id: uuid.UUID
    fecha: datetime
    usuario_id: uuid.UUID
    # Nombre y correo (o solo el correo) de quien lo registró: User.autor. La
    # lista de usuarios es solo para el superusuario, así que el historial lo trae
    # ya resuelto
    usuario: str | None = None


class TransaccionesPublic(SQLModel):
    data: list[TransaccionPublic]
    count: int


# Alerta: aviso que se muestra en el dashboard. Hay dos tipos: stock_minimo (el
# stock bajó del mínimo, RN-10) y caducidad (un lote está por vencer, RF-023).
# No se borran: al resolverse pasan a estado cerrada y guardan fecha_cierre.
class TipoAlerta(StrEnum):
    stock_minimo = "stock_minimo"
    caducidad = "caducidad"


class EstadoAlerta(StrEnum):
    activa = "activa"
    cerrada = "cerrada"


class Alerta(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    tipo: TipoAlerta
    estado: EstadoAlerta = Field(default=EstadoAlerta.activa, index=True)
    mensaje: str = Field(max_length=255)
    fecha_generacion: datetime = Field(default_factory=get_datetime_utc)
    fecha_cierre: datetime | None = None
    # CASCADE: si se borra el producto, se borran sus alertas. El índice evita
    # recorrer toda la tabla al sincronizar las alertas tras cada movimiento
    producto_id: uuid.UUID = Field(
        foreign_key="producto.id", ondelete="CASCADE", index=True
    )
    # Solo en alertas de caducidad: la entrada (lote) que va a vencer. Sirve para
    # no repetir la alerta del mismo lote
    transaccion_id: uuid.UUID | None = Field(
        default=None, foreign_key="transaccion.id", ondelete="CASCADE"
    )


class AlertaPublic(SQLModel):
    id: uuid.UUID
    tipo: TipoAlerta
    estado: EstadoAlerta
    mensaje: str
    fecha_generacion: datetime
    fecha_cierre: datetime | None
    producto_id: uuid.UUID
    transaccion_id: uuid.UUID | None
    # Solo en las de caducidad: el lote al que avisa. Con la fecha, el frontend
    # separa los lotes vencidos de los que están por vencer
    fecha_vencimiento: date | None = None
    lote_cantidad: int | None = None
    # Lo que queda del lote, calculado con crud.restante_por_lote
    lote_restante: int | None = None


# Dar de baja un lote: cuántas unidades se botan. Se pide porque las salidas
# no dicen de qué lote salen y lo que queda es un cálculo
class BajaLote(SQLModel):
    cantidad: int = Field(gt=0)


class AlertasPublic(SQLModel):
    data: list[AlertaPublic]
    count: int


# Respuesta genérica con un mensaje
class Message(SQLModel):
    message: str


# Respuesta del login con el token de acceso
class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"


class NewPassword(SQLModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


# Informes. Ajustes count inside entradas and salidas
class ResumenProducto(SQLModel):
    producto_id: uuid.UUID
    nombre: str
    unidad: str
    stock_inicial: int
    entradas: int
    salidas: int
    # Parte de las salidas que se botó (motivo merma)
    mermas: int
    # Neto de los ajustes del periodo, con signo: un ajuste de salida resta
    ajustes: int
    stock_final: int
    stock_minimo: int
    # Cuántas entradas y salidas se registraron en el periodo, sin los ajustes
    movimientos: int
    # Precios de hoy, no los del periodo: el valor final es una aproximación
    precio_unitario: int
    precio_promedio: int


class ResumenPublic(SQLModel):
    desde: datetime
    hasta: datetime
    # Cantidad de movimientos de entrada y de salida en [desde, hasta), ajustes
    # incluidos: ahorra dos peticiones aparte a /transacciones desde Informes
    entradas: int
    salidas: int
    data: list[ResumenProducto]
