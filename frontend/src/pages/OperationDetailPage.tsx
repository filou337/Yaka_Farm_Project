import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, can, isNetworkError, TYPE_LABELS, type Operation } from '../api'
import { db } from '../offline/db'
import { useOnline } from '../offline/hooks'
import { useAuth } from '../authContext'
import { Attachments } from '../components/Attachments'
import { StatusBadge } from '../components/StatusBadge'
import { convertHint, formatDate, formatMoney, formatQty } from '../format'
import { useReferentials } from '../useReferentials'

export function OperationDetailPage() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const navigate = useNavigate()
  const refs = useReferentials()
  const [op, setOp] = useState<Operation | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const online = useOnline()
  const notice = (useLocation().state as { notice?: string } | null)?.notice

  useEffect(() => {
    api
      .operation(id)
      .then(setOp)
      .catch(async (e) => {
        const local = isNetworkError(e) ? await db.operations.get(id).catch(() => undefined) : undefined
        if (local) setOp(local)
        else setError(e instanceof ApiError ? e.message : 'Erreur de chargement.')
      })
  }, [id])

  if (!me) return null
  if (!op) return error ? <p className="alert alert-error">{error}</p> : <p className="muted">Chargement…</p>

  async function run(action: () => Promise<Operation | void>, after?: () => void) {
    setError('')
    setBusy(true)
    try {
      const result = await action()
      if (result) setOp(result)
      after?.()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
      // En cas de conflit de version, recharger l'état à jour.
      if (e instanceof ApiError && e.status === 409) api.operation(id).then(setOp).catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const editable = op.status === 'DRAFT' || op.status === 'REJECTED'
  const canWrite = can(me, 'OPERATIONS:WRITE:PROJECT') || (op.author_id === me.user_id && can(me, 'OPERATIONS:WRITE:SELF'))
  const canValidate = can(me, 'OPERATIONS:VALIDATE:PROJECT')
  const name = (pid: string | null) => refs.participants.find((p) => p.id === pid)?.display_name ?? '—'
  const account = refs.accounts.find((a) => a.id === op.account_id)
  const activity = refs.activities.find((a) => a.id === op.activity_id)
  const campaign = refs.campaigns.find((c) => c.id === op.campaign_id)
  const hint = convertHint(op.total, op.currency, refs.project?.cfa_currency ?? null)

  return (
    <div className="stack">
      <div>
        <button type="button" className="btn btn-ghost back" onClick={() => navigate(-1)}>
          ← Retour
        </button>
        <div className="page-head">
          <div>
            <p className="eyebrow">
              {TYPE_LABELS[op.type]} du {formatDate(op.op_date)}
            </p>
            <h1 className="metric-lg">
              {op.type === 'SALE' ? '+' : '−'}{'\u00a0'}{formatMoney(op.total, op.currency)}
            </h1>
            {hint && <p className="muted small">{hint} (conversion indicative)</p>}
          </div>
          <StatusBadge status={op.status} />
        </div>
      </div>

      {op.status === 'REJECTED' && op.rejection_reason && (
        <p className="alert alert-error" role="note">
          Refusée : {op.rejection_reason}. Corrigez puis soumettez à nouveau.
        </p>
      )}
      {notice && (
        <p className="alert alert-warn" role="status">
          {notice}
        </p>
      )}
      {op.status === 'SUBMITTED' && !canValidate && <p className="alert alert-info">En attente de validation par un administrateur.</p>}
      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      <div className="card">
        <dl className="details">
          <dt>{op.type === 'SALE' ? 'Encaissé dans' : 'Payé depuis'}</dt>
          <dd>{account ? `${account.name} (${account.currency})` : '—'}</dd>
          <dt>Date du règlement</dt>
          <dd>{formatDate(op.paid_on)}</dd>
          <dt>{op.type === 'SALE' ? 'Sorti du stock de' : 'Entré en stock à'}</dt>
          <dd>{refs.locations.find((l) => l.id === op.location_id)?.name ?? '—'}</dd>
          <dt>Activité</dt>
          <dd>{activity?.name ?? 'Non affectée'}</dd>
          {campaign && (
            <>
              <dt>Campagne</dt>
              <dd>
                {campaign.name}
                {campaign.status === 'CLOSED' ? ' (clôturée)' : ''}
              </dd>
            </>
          )}
          {op.category && (
            <>
              <dt>Catégorie</dt>
              <dd>{op.category}</dd>
            </>
          )}
          <dt>{op.type === 'SALE' ? 'Client' : 'Fournisseur'}</dt>
          <dd>{op.counterparty ?? '—'}</dd>
          <dt>Réalisé par</dt>
          <dd>{name(op.executor_id)}</dd>
          {op.type === 'PURCHASE' && (
            <>
              <dt>Payé par</dt>
              <dd>{op.funder_id ? name(op.funder_id) : 'Caisse du projet'}</dd>
            </>
          )}
          {op.note && (
            <>
              <dt>Note</dt>
              <dd>{op.note}</dd>
            </>
          )}
        </dl>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Libellé</th>
              <th className="num">Quantité</th>
              <th className="num">Prix unitaire</th>
              <th className="num">Montant</th>
            </tr>
          </thead>
          <tbody>
            {op.lines.map((l) => {
              const product = refs.products.find((p) => p.id === l.product_id)
              return (
                <tr key={l.id}>
                  <td>{l.label}</td>
                  <td className="num">
                    {formatQty(l.quantity)} {product?.unit ?? ''}
                  </td>
                  <td className="num">{formatMoney(l.unit_price, op.currency)}</td>
                  <td className="num">{formatMoney(l.amount, op.currency)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <Attachments
        operationId={op.id}
        items={op.attachments}
        canAdd={canWrite || canValidate}
        canDelete={canWrite && editable}
        online={online}
        queueable={me.personal_device}
        onChange={() => api.operation(id).then(setOp).catch(() => {})}
      />

      {rejecting && (
        <form
          className="card form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => api.rejectOperation(op.id, op.version, reason), () => setRejecting(false))
          }}
        >
          <label className="field">
            Motif du refus (visible par l’auteur)
            <textarea required maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRejecting(false)}>
              Annuler
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy || !reason.trim()}>
              Confirmer le refus
            </button>
          </div>
        </form>
      )}

      {confirmDelete && (
        <div className="card form" role="alertdialog" aria-label="Confirmer la suppression">
          <p>Supprimer définitivement ce brouillon ?</p>
          <div className="actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => run(() => api.deleteOperation(op.id, op.version), () => navigate('/operations', { replace: true }))}
            >
              Supprimer
            </button>
          </div>
        </div>
      )}

      {!online && <p className="muted small">Hors ligne : consultation seulement. Les actions reviennent avec le réseau.</p>}

      {online && !rejecting && !confirmDelete && (
        <div className="actions">
          {editable && canWrite && (
            <>
              <button type="button" className="btn btn-ghost danger-text" onClick={() => setConfirmDelete(true)}>
                Supprimer
              </button>
              <Link to={`/operations/${op.id}/modifier`} className="btn btn-secondary">
                Modifier
              </Link>
            </>
          )}
          {op.status === 'DRAFT' && canWrite && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => api.submitOperation(op.id, op.version))}>
              Soumettre pour validation
            </button>
          )}
          {op.status === 'SUBMITTED' && canValidate && (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setRejecting(true)}>
                Refuser
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => api.validateOperation(op.id, op.version))}>
                Valider
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
