import uuid

from sqlalchemy.orm import Session

from app.models import AuditEvent


def record(
    db: Session,
    action: str,
    *,
    project_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    entity: str | None = None,
    entity_id: object = None,
    reason: str | None = None,
    before: dict | None = None,
    after: dict | None = None,
) -> None:
    """Ajoute un événement dans la même transaction que l'action métier (pas de commit ici)."""
    db.add(
        AuditEvent(
            project_id=project_id,
            actor_id=actor_id,
            action=action,
            entity=entity,
            entity_id=str(entity_id) if entity_id is not None else None,
            reason=reason,
            before=before,
            after=after,
        )
    )
