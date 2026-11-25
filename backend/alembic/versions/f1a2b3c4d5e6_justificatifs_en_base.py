"""justificatifs rangés dans la base

L'hébergement gratuit n'a pas de disque durable : le contenu des justificatifs passe dans la table.
Les fichiers déjà présents dans l'ancien dossier (YAKA_ATTACHMENTS_DIR) sont recopiés s'ils existent.

Revision ID: f1a2b3c4d5e6
Revises: 8affd43fa36a
Create Date: 2026-11-25 10:00:00

"""
import re
from pathlib import Path
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f1a2b3c4d5e6'
down_revision: Union[str, Sequence[str], None] = '8affd43fa36a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('attachments', sa.Column('data', sa.LargeBinary(), nullable=True))

    from app.core.config import settings
    folder = Path(settings.attachments_dir)
    if not folder.is_dir():
        return
    conn = op.get_bind()
    for key in conn.execute(sa.text("SELECT storage_key FROM attachments")).scalars():
        path = folder / key
        if re.fullmatch(r"[0-9a-f]{32}", key) and path.is_file():
            conn.execute(sa.text("UPDATE attachments SET data = :d WHERE storage_key = :k"), {"d": path.read_bytes(), "k": key})


def downgrade() -> None:
    op.drop_column('attachments', 'data')
