"""Producto: precio_promedio, aparte del último precio (precio_unitario)

Revision ID: b9e3d7c1a5f4
Revises: f2d6b8a4c0e3
Create Date: 2026-12-22 12:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "b9e3d7c1a5f4"
down_revision = "f2d6b8a4c0e3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "producto",
        sa.Column("precio_promedio", sa.Integer(), nullable=False, server_default="0"),
    )
    # Hasta la primera entrada con costo, el promedio es el precio que ya tenían
    op.execute("UPDATE producto SET precio_promedio = precio_unitario")


def downgrade():
    op.drop_column("producto", "precio_promedio")
