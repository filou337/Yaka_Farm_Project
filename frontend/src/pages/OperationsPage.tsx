import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, can, TYPE_LABELS, type Operation, type OperationStatus, type OperationType } from '../api'
import { useAuth } from '../auth'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatMoney } from '../format'
import { useReferentials } from '../useReferentials'

export function OperationsPage() {
  const { me } = useAuth()
  const navigate = useNavigate()
  const refs = useReferentials()
  // Les filtres vivent dans l'URL : le retour depuis le détail les restaure.
  const [params, setParams] = useSearchParams()
  const type = (params.get('type') ?? '') as OperationType | ''
  const status = (params.get('status') ?? '') as OperationStatus | ''
  const activity = params.get('activity_id') ?? ''
  const [ops, setOps] = useState<Operation[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .operations({ type: type || undefined, status: status || undefined, activity_id: activity || undefined })
      .then((r) => {
        setOps(r)
        setError('')
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Erreur de chargement.'))
  }, [type, status, activity])

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const canWrite = me ? can(me, 'OPERATIONS:WRITE:SELF') : false
  const activityName = (id: string | null) => refs.activities.find((a) => a.id === id)?.name ?? '—'
  const label = (op: Operation) => op.counterparty || op.lines[0]?.label || TYPE_LABELS[op.type]

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Achats et ventes</h1>
          <p className="muted">Opérations au comptant. Une opération validée ne se modifie plus.</p>
        </div>
        {canWrite && (
          <div className="actions">
            <Link to="/operations/nouvelle?type=SALE" className="btn btn-primary">
              + Vente
            </Link>
            <Link to="/operations/nouvelle?type=PURCHASE" className="btn btn-secondary">
              + Achat
            </Link>
          </div>
        )}
      </div>

      <div className="filters" role="group" aria-label="Filtres">
        <label className="field">
          Type
          <select value={type} onChange={(e) => setFilter('type', e.target.value)}>
            <option value="">Tous</option>
            <option value="SALE">Ventes</option>
            <option value="PURCHASE">Achats</option>
          </select>
        </label>
        <label className="field">
          État
          <select value={status} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">Tous</option>
            <option value="DRAFT">Brouillons</option>
            <option value="SUBMITTED">À valider</option>
            <option value="VALIDATED">Validées</option>
            <option value="REJECTED">Refusées</option>
          </select>
        </label>
        <label className="field">
          Activité
          <select value={activity} onChange={(e) => setFilter('activity_id', e.target.value)}>
            <option value="">Toutes</option>
            {refs.activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {(error || refs.error) && (
        <p className="alert alert-error" role="alert">
          {error || refs.error}
        </p>
      )}

      {ops === null ? (
        <p className="muted">Chargement…</p>
      ) : ops.length === 0 ? (
        <div className="card empty">
          <h2>Aucune opération</h2>
          <p className="muted">
            {params.toString() ? 'Aucun résultat avec ces filtres.' : 'Enregistrez une première vente ou un premier achat.'}
          </p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table-click">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Libellé</th>
                <th className="hide-sm">Activité</th>
                <th className="num">Montant</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {ops.map((op) => (
                <tr
                  key={op.id}
                  tabIndex={0}
                  onClick={() => navigate(`/operations/${op.id}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`/operations/${op.id}`)}
                >
                  <td>{formatDate(op.op_date)}</td>
                  <td>
                    <span className={`flow ${op.type === 'SALE' ? 'flow-in' : 'flow-out'}`}>
                      {op.type === 'SALE' ? '↗' : '↘'} {TYPE_LABELS[op.type]}
                    </span>
                  </td>
                  <td className="ellipsis">{label(op)}</td>
                  <td className="hide-sm">{activityName(op.activity_id)}</td>
                  <td className="num">
                    {op.type === 'SALE' ? '+' : '−'} {formatMoney(op.total, op.currency)}
                  </td>
                  <td>
                    <StatusBadge status={op.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
