"""Producto: precio_unitario (costo en pesos, sin centavos)

Revision ID: a7c3e9d1b2f4
Revises: 134d3d41fecc
Create Date: 2026-12-07 10:00:00.000000

"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "a7c3e9d1b2f4"
down_revision = "134d3d41fecc"
branch_labels = None
depends_on = None


def upgrade():
    # Los productos que ya existen quedan con precio 0
    op.add_column(
        "producto",
        sa.Column("precio_unitario", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade():
    op.drop_column("producto", "precio_unitario")
