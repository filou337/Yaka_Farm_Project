"""inscriptions : demandes de compte en attente de validation

Revision ID: a3c5e7f9b1d2
Revises: f1a2b3c4d5e6
Create Date: 2026-12-21 16:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a3c5e7f9b1d2'
down_revision: Union[str, Sequence[str], None] = 'f1a2b3c4d5e6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Rempli tant qu'une demande d'inscription attend la décision de l'administrateur ; vide sinon.
    op.add_column('users', sa.Column('signup_requested_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'signup_requested_at')
