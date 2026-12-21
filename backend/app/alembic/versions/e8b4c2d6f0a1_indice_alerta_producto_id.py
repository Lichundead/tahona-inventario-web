"""Alerta: índice en producto_id

Revision ID: e8b4c2d6f0a1
Revises: a3f9c1e7b5d2
Create Date: 2026-12-21 18:15:00.000000

"""

from alembic import op

# revision identifiers, used by Alembic.
revision = "e8b4c2d6f0a1"
down_revision = "a3f9c1e7b5d2"
branch_labels = None
depends_on = None


def upgrade():
    # PostgreSQL no indexa solo las claves foráneas. Sin índice, cada movimiento
    # recorre toda la tabla alerta al sincronizar stock mínimo y caducidad
    op.create_index(
        op.f("ix_alerta_producto_id"), "alerta", ["producto_id"], unique=False
    )


def downgrade():
    op.drop_index(op.f("ix_alerta_producto_id"), table_name="alerta")
