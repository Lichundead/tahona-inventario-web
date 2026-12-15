"""Transaccion: índice en producto_id

Revision ID: b4d8f2a6c1e3
Revises: a7c3e9d1b2f4
Create Date: 2026-12-15 10:00:00.000000

"""

from alembic import op

# revision identifiers, used by Alembic.
revision = "b4d8f2a6c1e3"
down_revision = "a7c3e9d1b2f4"
branch_labels = None
depends_on = None


def upgrade():
    # PostgreSQL no indexa solo las claves foráneas. Sin índice, el stock de un
    # producto (crud.get_stock) recorre todo el historial de movimientos
    op.create_index(
        op.f("ix_transaccion_producto_id"), "transaccion", ["producto_id"], unique=False
    )


def downgrade():
    op.drop_index(op.f("ix_transaccion_producto_id"), table_name="transaccion")
