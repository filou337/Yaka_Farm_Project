import { STATUS_LABELS, type OperationStatus } from '../api'

const TONE: Record<OperationStatus, string> = {
  DRAFT: 'badge-neutral',
  SUBMITTED: 'badge-info',
  VALIDATED: 'badge-ok',
  REJECTED: 'badge-error',
}

export function StatusBadge({ status }: { status: OperationStatus }) {
  return <span className={`badge ${TONE[status]}`}>{STATUS_LABELS[status]}</span>
}
