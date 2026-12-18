"""User: version_sesion (revocar sesiones)

Revision ID: a3f9c1e7b5d2
Revises: d7a2c4e8f1b3
Create Date: 2026-12-18 12:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "a3f9c1e7b5d2"
down_revision = "d7a2c4e8f1b3"
branch_labels = None
depends_on = None


def upgrade():
    # Los usuarios que ya existen empiezan en 0. Como la versión entra en la
    # clave de los tokens, al desplegar se cierran todas las sesiones abiertas
    op.add_column(
        "user",
        sa.Column("version_sesion", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade():
    op.drop_column("user", "version_sesion")
