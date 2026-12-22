"""Transaccion: costo_unitario (lo que costó cada unidad de la entrada)

Revision ID: f2d6b8a4c0e3
Revises: e8b4c2d6f0a1
Create Date: 2026-12-22 10:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "f2d6b8a4c0e3"
down_revision = "e8b4c2d6f0a1"
branch_labels = None
depends_on = None


def upgrade():
    # Los movimientos que ya existen quedan sin costo: no se sabe cuál fue
    op.add_column(
        "transaccion", sa.Column("costo_unitario", sa.Integer(), nullable=True)
    )


def downgrade():
    op.drop_column("transaccion", "costo_unitario")
