import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError, isNetworkError, TYPE_LABELS, type Operation, type OperationInput, type OperationType } from '../api'
import { useAuth } from '../authContext'
import { db, type OutboxEntry } from '../offline/db'
import { discard, queueAttachment, queueOperation } from '../offline/sync'
import { Attachments } from '../components/Attachments'
import { MAX_BYTES, shrink, sizeText } from '../attachmentFiles'
import { convertHint, formatMoney, parseDecimal, today } from '../format'
import { useReferentials } from '../useReferentials'

interface LineDraft {
  key: number
  product_id: string
  label: string
  quantity: string
  unit_price: string
}

const PURCHASE_CATEGORIES = ['Semences et plants', 'Engrais et traitements', 'Main-d’œuvre', 'Carburant', 'Transport', 'Matériel', 'Alimentation animale', 'Autre']

let lineKey = 0
const emptyLine = (): LineDraft => ({ key: ++lineKey, product_id: '', label: '', quantity: '', unit_price: '' })

export function OperationFormPage({ local = false }: { local?: boolean }) {
  const { id } = useParams()
  const { me } = useAuth()
  const [localEntry, setLocalEntry] = useState<OutboxEntry | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const refs = useReferentials()

  const [existing, setExisting] = useState<Operation | null>(null)
  const [type, setType] = useState<OperationType>(params.get('type') === 'PURCHASE' ? 'PURCHASE' : 'SALE')
  const [opDate, setOpDate] = useState(today())
  const [paidOn, setPaidOn] = useState('')
  const [accountId, setAccountId] = useState('')
  const [activityId, setActivityId] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [category, setCategory] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [executorId, setExecutorId] = useState('')
  const [funderId, setFunderId] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Justificatifs choisis pendant la saisie : envoyés avec l'opération (ou mis en file avec elle).
  const [files, setFiles] = useState<{ key: string; blob: Blob; name: string }[]>([])
  const [picking, setPicking] = useState(false)
  // Identifiant fixé dès l'ouverture du formulaire : un double envoi ne crée pas de doublon.
  const newId = useRef(crypto.randomUUID())

  /** Pré-remplit le formulaire depuis une opération du serveur ou une saisie locale. */
  function prefill(op: OperationInput) {
    setType(op.type)
        setOpDate(op.op_date)
        setPaidOn(op.paid_on && op.paid_on !== op.op_date ? op.paid_on : '')
        setAccountId(op.account_id)
        setActivityId(op.activity_id ?? '')
        setCampaignId(op.campaign_id ?? '')
        setLocationId(op.location_id ?? '')
        setCategory(op.category ?? '')
        setCounterparty(op.counterparty ?? '')
        setExecutorId(op.executor_id ?? '')
        setFunderId(op.funder_id ?? '')
        setNote(op.note ?? '')
        setLines(op.lines.map((l) => ({ key: ++lineKey, product_id: l.product_id ?? '', label: l.label, quantity: l.quantity, unit_price: l.unit_price })))
  }

  useEffect(() => {
    if (!id) return
    if (local) {
      // Saisie pas encore envoyée : elle se corrige sur l'appareil.
      db.outbox
        .get(id)
        .then((entry) => {
          if (!entry) return setError('Cette saisie a déjà été envoyée ou supprimée.')
          setLocalEntry(entry)
          prefill(entry.payload as OperationInput)
        })
        .catch(() => setError('Stockage local indisponible.'))
      return
    }
    api
      .operation(id)
      .then((op) => {
        setExisting(op)
        prefill(op)
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Erreur de chargement.'))
  }, [id, local])

  const accounts = refs.accounts.filter((a) => a.active || a.id === accountId)
  // Une seule caisse disponible : elle est choisie d'office.
  const selectedAccountId = accountId || (accounts.length === 1 ? accounts[0].id : '')

  // Campagnes ouvertes (de l'activité choisie, le cas échéant) ; la campagne déjà choisie reste visible.
  const campaigns = refs.campaigns.filter(
    (c) => c.id === campaignId || (c.status === 'OPEN' && (!activityId || c.activity_id === activityId)),
  )

  const account = refs.accounts.find((a) => a.id === selectedAccountId)
  const currency = account?.currency ?? 'EUR'

  // Aperçu du total (affichage seulement ; le serveur recalcule et arrondit).
  const preview = useMemo(
    () =>
      lines.reduce((sum, l) => {
        const q = parseDecimal(l.quantity)
        const p = parseDecimal(l.unit_price)
        return q && p ? sum + Number(q) * Number(p) : sum
      }, 0),
    [lines],
  )

  function updateLine(key: number, patch: Partial<LineDraft>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  function buildInput(): OperationInput | string {
    if (!selectedAccountId) return 'Choisissez la caisse ou le compte.'
    if (type === 'SALE' && !locationId) return 'Choisissez le lieu de stockage d’où sortent les produits.'
    const out = []
    for (const [i, l] of lines.entries()) {
      const quantity = parseDecimal(l.quantity)
      const unit_price = parseDecimal(l.unit_price)
      if (!quantity || Number(quantity) <= 0) return `Ligne ${i + 1} : quantité invalide.`
      if (unit_price === null) return `Ligne ${i + 1} : prix invalide.`
      if (type === 'SALE' && !l.product_id) return `Ligne ${i + 1} : choisissez un produit.`
      if (!l.product_id && !l.label.trim()) return `Ligne ${i + 1} : indiquez un libellé.`
      out.push({ product_id: l.product_id || null, label: l.label.trim(), quantity, unit_price })
    }
    return {
      type,
      op_date: opDate,
      paid_on: paidOn || null,
      account_id: selectedAccountId,
      activity_id: activityId || null,
      campaign_id: campaignId || null,
      location_id: locationId || null,
      category: type === 'PURCHASE' ? category || null : null,
      counterparty: counterparty.trim() || null,
      note: note.trim() || null,
      executor_id: executorId || null,
      funder_id: type === 'PURCHASE' ? funderId || null : null,
      lines: out,
    }
  }

  async function pick(inputEl: HTMLInputElement) {
    const chosen = Array.from(inputEl.files ?? [])
    inputEl.value = ''
    setPicking(true)
    setError('')
    for (const file of chosen) {
      const { blob, name } = await shrink(file)
      if (blob.size > MAX_BYTES) {
        setError(`${file.name} : fichier trop lourd (5 Mo au maximum).`)
        continue
      }
      setFiles((fs) => (fs.length >= 10 ? fs : [...fs, { key: crypto.randomUUID(), blob, name }]))
    }
    setPicking(false)
  }

  async function save(e: FormEvent, andSubmit: boolean) {
    e.preventDefault()
    const input = buildInput()
    if (typeof input === 'string') return setError(input)
    setError('')
    setBusy(true)
    try {
      // Appareil personnel : toute nouvelle saisie passe par la file d'envoi (marche avec ou sans réseau).
      if (!existing && me?.personal_device) {
        const opId = localEntry?.id ?? newId.current
        await queueOperation({ ...input, id: opId }, andSubmit)
        for (const f of files) await queueAttachment(opId, f.blob, f.name)
        navigate('/operations', { replace: true })
        return
      }
      let op = existing
        ? await api.updateOperation(existing.id, existing.version, input)
        : await api.createOperation({ ...input, id: newId.current })
      if (andSubmit) op = await api.submitOperation(op.id, op.version)
      // L'opération est enregistrée : un justificatif refusé se rajoute depuis sa fiche.
      let notice = ''
      for (const f of files) {
        try {
          await api.uploadAttachment(op.id, f.blob, f.name, f.key)
        } catch (err) {
          notice = `Opération enregistrée, mais justificatif « ${f.name} » non envoyé : ${err instanceof ApiError ? err.message : 'erreur'} Ajoutez-le ci-dessous.`
        }
      }
      navigate(`/operations/${op.id}`, { replace: true, state: notice ? { notice } : undefined })
    } catch (err) {
      setError(
        isNetworkError(err)
          ? existing
            ? 'Pas de réseau : la modification d’une opération déjà envoyée nécessite une connexion.'
            : 'Pas de réseau. Cochez « Appareil personnel » à la connexion pour pouvoir saisir hors ligne.'
          : err instanceof ApiError
            ? err.message
            : 'Une erreur est survenue.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (refs.loading) return <p className="muted">Chargement…</p>

  if (refs.accounts.length === 0) {
    return (
      <div className="card empty">
        <h2>Aucune caisse ni compte</h2>
        <p className="muted">Créez d’abord une caisse ou un compte dans les paramètres pour enregistrer des opérations.</p>
        <Link to="/parametres" className="btn btn-primary">
          Ouvrir les paramètres
        </Link>
      </div>
    )
  }

  const hint = preview > 0 ? convertHint(preview, currency, refs.project?.cfa_currency ?? null) : null
  const isSale = type === 'SALE'

  return (
    <form className="stack" onSubmit={(e) => save(e, false)}>
      <div>
        <Link to="/operations" className="btn btn-ghost back">
          ← Opérations
        </Link>
        <h1>{existing || localEntry ? `Modifier : ${TYPE_LABELS[type].toLowerCase()}` : isSale ? 'Nouvelle vente' : 'Nouvel achat'}</h1>
        {localEntry?.status === 'failed' && (
          <p className="alert alert-error" role="note">
            Refusée à l’envoi : {localEntry.error} Corrigez puis enregistrez pour renvoyer.
          </p>
        )}
        {localEntry?.status === 'pending' && <p className="alert alert-info">Saisie pas encore envoyée : elle partira au retour du réseau.</p>}
        {existing?.rejection_reason && (
          <p className="alert alert-error" role="note">
            Refusée : {existing.rejection_reason}
          </p>
        )}
      </div>

      <div className="card form grid-2">
        <label className="field">
          Date de l’opération
          <input type="date" required value={opDate} max={today()} onChange={(e) => setOpDate(e.target.value)} />
        </label>
        <label className="field">
          {isSale ? 'Encaissé dans' : 'Payé depuis'}
          <select required value={selectedAccountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Choisir…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Activité
          <select
            value={activityId}
            onChange={(e) => {
              setActivityId(e.target.value)
              // Une campagne appartient à une seule activité.
              if (refs.campaigns.find((c) => c.id === campaignId)?.activity_id !== e.target.value) setCampaignId('')
            }}
          >
            <option value="">Non affectée</option>
            {refs.activities.filter((a) => a.active || a.id === activityId).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {campaigns.length > 0 && (
          <label className="field">
            Campagne
            <select
              value={campaignId}
              onChange={(e) => {
                setCampaignId(e.target.value)
                const c = refs.campaigns.find((x) => x.id === e.target.value)
                if (c) setActivityId(c.activity_id)
              }}
            >
              <option value="">Hors campagne</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {activityId ? c.name : `${refs.activities.find((a) => a.id === c.activity_id)?.name ?? '?'} — ${c.name}`}
                  {c.status === 'CLOSED' ? ' (clôturée)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          {isSale ? 'Sorti du stock de' : 'Entré en stock à (produits seulement)'}
          <select required={isSale} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">{isSale ? 'Choisir…' : 'Pas d’entrée en stock'}</option>
            {refs.locations.filter((l) => l.active || l.id === locationId).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          {isSale && refs.locations.length === 0 && <span className="muted small">Aucun lieu : créez-en un dans Paramètres.</span>}
        </label>
        {!isSale && (
          <label className="field">
            Catégorie
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Choisir…</option>
              {PURCHASE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          {isSale ? 'Client (facultatif)' : 'Fournisseur (facultatif)'}
          <input maxLength={120} value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
        </label>
        <label className="field">
          Réalisé par
          <select value={executorId} onChange={(e) => setExecutorId(e.target.value)}>
            <option value="">—</option>
            {refs.participants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.display_name}
              </option>
            ))}
          </select>
        </label>
        {!isSale && (
          <label className="field">
            Payé par (financeur)
            <select value={funderId} onChange={(e) => setFunderId(e.target.value)}>
              <option value="">Caisse du projet</option>
              {refs.participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          Date du règlement (si différente)
          <input type="date" value={paidOn} min={opDate} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
      </div>

      <div className="card form">
        <h2>Lignes</h2>
        {lines.map((l, i) => {
          const product = refs.products.find((p) => p.id === l.product_id)
          const q = parseDecimal(l.quantity)
          const p = parseDecimal(l.unit_price)
          return (
            <fieldset key={l.key} className="line">
              <legend className="sr-only">Ligne {i + 1}</legend>
              <label className="field">
                Produit{isSale ? '' : ' (facultatif)'}
                <select value={l.product_id} onChange={(e) => updateLine(l.key, { product_id: e.target.value })}>
                  <option value="">{isSale ? 'Choisir…' : 'Aucun'}</option>
                  {refs.products.filter((x) => x.active || x.id === l.product_id).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} ({x.unit})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Libellé{l.product_id ? ' (facultatif)' : ''}
                <input maxLength={200} value={l.label} placeholder={product?.name ?? ''} onChange={(e) => updateLine(l.key, { label: e.target.value })} />
              </label>
              <label className="field">
                Quantité{product ? ` (${product.unit})` : ''}
                <input inputMode="decimal" required value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} />
              </label>
              <label className="field">
                Prix unitaire ({currency})
                <input inputMode="decimal" required value={l.unit_price} onChange={(e) => updateLine(l.key, { unit_price: e.target.value })} />
              </label>
              <div className="line-total">
                <span className="muted small">Montant</span>
                <strong>{q && p ? formatMoney(Number(q) * Number(p), currency) : '—'}</strong>
              </div>
              {lines.length > 1 && (
                <button type="button" className="btn btn-ghost" aria-label={`Retirer la ligne ${i + 1}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  Retirer
                </button>
              )}
            </fieldset>
          )
        })}
        <button type="button" className="btn btn-secondary add-line" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
          + Ajouter une ligne
        </button>
        <div className="total-row">
          <span>Total</span>
          <span className="metric">{formatMoney(preview, currency)}</span>
          {hint && <span className="muted small">{hint}</span>}
        </div>
      </div>

      <div className="card form">
        <label className="field">
          Note (facultatif)
          <textarea maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>

      {localEntry ? (
        // Saisie pas encore envoyée : ses justificatifs attendent avec elle dans la file.
        <Attachments operationId={localEntry.id} items={[]} canAdd canDelete online={false} forceQueue onChange={() => {}} />
      ) : (
        !existing && (
          <section className="card attachments" aria-labelledby="att-new-title">
            <div className="att-head">
              <div>
                <h2 id="att-new-title">Justificatifs</h2>
                <p className="muted small">Photo du reçu ou facture en PDF, 5 Mo au maximum. Envoyés avec l’opération, même hors ligne.</p>
              </div>
              <input
                type="file"
                accept="image/*,application/pdf"
                multiple
                className="sr-only"
                id="att-new"
                disabled={picking}
                onChange={(e) => void pick(e.currentTarget)}
              />
              <label htmlFor="att-new" className={`btn btn-secondary ${picking ? 'is-disabled' : ''}`}>
                📎 Ajouter une photo ou un PDF
              </label>
            </div>
            {picking && <p className="muted small" role="status">Préparation de la photo…</p>}
            {files.length > 0 && (
              <ul className="pending-list att-pending">
                {files.map((f) => (
                  <li key={f.key}>
                    <div className="pending-main">
                      <span className="ellipsis">📎 {f.name}</span>
                      <span className="row-actions">
                        <span className="muted small">{sizeText(f.blob.size)}</span>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))}>
                          Retirer
                        </button>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      )}

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {confirmDiscard && localEntry && (
        <div className="card form" role="alertdialog" aria-label="Supprimer la saisie">
          <p>Supprimer définitivement cette saisie non envoyée ?</p>
          <div className="actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDiscard(false)}>
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void discard(localEntry.id).then(() => navigate('/operations', { replace: true }))}
            >
              Supprimer
            </button>
          </div>
        </div>
      )}

      <div className="actions sticky-actions">
        {localEntry && !confirmDiscard && (
          <button type="button" className="btn btn-ghost danger-text" onClick={() => setConfirmDiscard(true)}>
            Supprimer
          </button>
        )}
        <button type="submit" className="btn btn-secondary" disabled={busy}>
          Enregistrer le brouillon
        </button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={(e) => save(e, true)}>
          {busy ? 'Envoi…' : 'Enregistrer et soumettre'}
        </button>
      </div>
    </form>
  )
}
