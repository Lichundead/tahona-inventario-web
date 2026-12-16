"""Transaccion: motivo (consumo o merma)

Revision ID: c5e1a9d3f7b2
Revises: b4d8f2a6c1e3
Create Date: 2026-12-16 11:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "c5e1a9d3f7b2"
down_revision = "b4d8f2a6c1e3"
branch_labels = None
depends_on = None

motivo = sa.Enum("consumo", "merma", name="motivosalida")


def upgrade():
    motivo.create(op.get_bind(), checkfirst=True)
    # Los movimientos que ya existen quedan como consumo
    op.add_column(
        "transaccion",
        sa.Column("motivo", motivo, nullable=False, server_default="consumo"),
    )


def downgrade():
    op.drop_column("transaccion", "motivo")
    motivo.drop(op.get_bind(), checkfirst=True)
