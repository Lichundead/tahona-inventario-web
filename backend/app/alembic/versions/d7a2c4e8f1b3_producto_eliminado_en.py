"""Producto: eliminado_en (borrado lógico)

Revision ID: d7a2c4e8f1b3
Revises: c5e1a9d3f7b2
Create Date: 2026-12-17 12:00:00.000000

"""

import sqlalchemy as sa
import sqlmodel.sql.sqltypes
from alembic import op

# revision identifiers, used by Alembic.
revision = "d7a2c4e8f1b3"
down_revision = "c5e1a9d3f7b2"
branch_labels = None
depends_on = None


def upgrade():
    # Los productos que ya existen quedan activos (NULL)
    op.add_column(
        "producto",
        sa.Column("eliminado_en", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True),
    )


def downgrade():
    op.drop_column("producto", "eliminado_en")
