import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, can, canExport, isNetworkError, TYPE_LABELS, type Operation, type OperationInput, type OperationStatus, type OperationType } from '../api'
import { useAuth } from '../authContext'
import { ExportButtons } from '../components/ExportButtons'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatMoney } from '../format'
import { db, getKV, type AttachmentUpload } from '../offline/db'
import { useOutbox, useSyncState } from '../offline/hooks'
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
  const campaign = params.get('campaign_id') ?? ''
  const [ops, setOps] = useState<Operation[] | null>(null)
  const [error, setError] = useState('')
  const [cached, setCached] = useState(false)
  const allOutbox = useOutbox()
  const outbox = allOutbox.filter((e) => e.kind === 'create_operation')
  const queuedFiles = (opId: string) =>
    allOutbox.filter((e) => e.kind === 'upload_attachment' && (e.payload as AttachmentUpload).operation_id === opId).length
  const { lastSyncAt } = useSyncState()

  useEffect(() => {
    const filters = {
      type: type || undefined,
      status: status || undefined,
      activity_id: activity || undefined,
      campaign_id: campaign || undefined,
    }
    api
      .operations(filters)
      .then(async (r) => {
        setOps(r)
        setCached(false)
        setError('')
        // Copie locale (appareil personnel) pour consulter hors ligne.
        if (!type && !status && !activity && !campaign && (await getKV('identity'))) {
          await db.transaction('rw', db.operations, async () => {
            await db.operations.clear()
            await db.operations.bulkPut(r)
          }).catch(() => {})
        }
      })
      .catch(async (e) => {
        if (isNetworkError(e)) {
          const local = await db.operations.toArray().catch(() => [] as Operation[])
          if (local.length || (await getKV('identity'))) {
            setOps(
              local
                .filter(
                  (o) =>
                    (!filters.type || o.type === filters.type) &&
                    (!filters.status || o.status === filters.status) &&
                    (!filters.activity_id || o.activity_id === filters.activity_id) &&
                    (!filters.campaign_id || o.campaign_id === filters.campaign_id),
                )
                .sort((a, b) => b.op_date.localeCompare(a.op_date)),
            )
            setCached(true)
            setError('')
            return
          }
        }
        setError(e instanceof ApiError ? e.message : 'Erreur de chargement.')
      })
  }, [type, status, activity, campaign, lastSyncAt]) // rechargée après chaque synchronisation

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
        <div className="actions">
          {me && canExport(me, 'OPERATIONS') && <ExportButtons path="operations" params={{ type, status, activity_id: activity, campaign_id: campaign }} />}
          {canWrite && (
            <>
              <Link to="/operations/nouvelle?type=SALE" className="btn btn-primary">
                + Vente
              </Link>
              <Link to="/operations/nouvelle?type=PURCHASE" className="btn btn-secondary">
                + Achat
              </Link>
            </>
          )}
        </div>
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
        {refs.campaigns.length > 0 && (
          <label className="field">
            Campagne
            <select value={campaign} onChange={(e) => setFilter('campaign_id', e.target.value)}>
              <option value="">Toutes</option>
              {refs.campaigns
                .filter((c) => !activity || c.activity_id === activity)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {activity ? c.name : `${refs.activities.find((a) => a.id === c.activity_id)?.name ?? '?'} — ${c.name}`}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>

      {(error || refs.error) && (
        <p className="alert alert-error" role="alert">
          {error || refs.error}
        </p>
      )}

      {cached && <p className="muted small">Liste enregistrée sur cet appareil ; elle sera mise à jour au retour du réseau.</p>}

      {outbox.length > 0 && (
        <section className="card table-wrap" aria-label="Saisies en attente d’envoi">
          <h2 className="table-title">En attente d’envoi</h2>
          <table className="table-click">
            <tbody>
              {outbox.map((e) => {
                const p = e.payload as OperationInput
                const total = p.lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price), 0)
                const acc = refs.accounts.find((a) => a.id === p.account_id)
                return (
                  <tr
                    key={e.id}
                    tabIndex={0}
                    onClick={() => navigate(`/operations/locale/${e.id}`)}
                    onKeyDown={(ev) => ev.key === 'Enter' && navigate(`/operations/locale/${e.id}`)}
                  >
                    <td>{formatDate(p.op_date)}</td>
                    <td>
                      <span className={`flow ${p.type === 'SALE' ? 'flow-in' : 'flow-out'}`}>
                        {p.type === 'SALE' ? '↗' : '↘'} {TYPE_LABELS[p.type]}
                      </span>
                    </td>
                    <td className="ellipsis hide-sm">{p.counterparty || p.lines[0]?.label || refs.products.find((x) => x.id === p.lines[0]?.product_id)?.name || ''}</td>
                    <td className="num">
                      {acc ? formatMoney(total, acc.currency) : '—'}
                      {queuedFiles(e.id) > 0 && <span className="muted small block">📎 {queuedFiles(e.id)}</span>}
                    </td>
                    <td>
                      {e.status === 'failed' ? (
                        <span className="badge badge-error" title={e.error ?? ''}>À corriger</span>
                      ) : (
                        <span className="badge badge-info">À synchroniser</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      {ops === null ? (
        <p className="muted">Chargement…</p>
      ) : ops.length === 0 && outbox.length > 0 ? null : ops.length === 0 ? (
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
