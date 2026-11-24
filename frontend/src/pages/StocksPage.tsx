import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  api,
  ApiError,
  can,
  canExport,
  isNetworkError,
  MOVEMENT_LABELS,
  type Currency,
  type MovementInput,
  type StockMovement,
  type StockState,
} from '../api'
import { useAuth } from '../authContext'
import { ExportButtons } from '../components/ExportButtons'
import { formatDate, formatMoney, formatQty, parseDecimal, today } from '../format'
import { getKV, setKV } from '../offline/db'
import { useOnline, useOutbox, useSyncState } from '../offline/hooks'
import { discard, queueMovement, retry } from '../offline/sync'
import { useReferentials } from '../useReferentials'

type Kind = 'HARVEST' | 'LOSS' | 'ADJUSTMENT'

/** Copie locale des stocks (appareil personnel) pour les consulter hors ligne. */
interface StockCache {
  state: StockState
  moves: StockMovement[]
  at: string
}

const KIND_HELP: Record<Kind, string> = {
  HARVEST: 'Entrée de récolte ou de production. La valeur est facultative (coût de production connu).',
  LOSS: 'Sortie pour perte, casse ou péremption, au coût moyen. Motif obligatoire.',
  ADJUSTMENT: 'Saisissez la quantité réellement comptée : l’écart avec le stock est enregistré. Motif obligatoire.',
}

type Loaded = { state: StockState; moves: StockMovement[]; cachedAt: string | null } | { error: string }

/** Charge les stocks ; sans réseau, reprend la copie de l'appareil. */
async function fetchStocks(): Promise<Loaded> {
  try {
    const [state, moves] = await Promise.all([api.stocks(), api.movements()])
    if (await getKV('identity')) await setKV('stocks', { state, moves, at: new Date().toISOString() } satisfies StockCache)
    return { state, moves, cachedAt: null }
  } catch (e) {
    const cached = isNetworkError(e) ? await getKV<StockCache>('stocks') : undefined
    if (cached) return { state: cached.state, moves: cached.moves, cachedAt: cached.at }
    return {
      error: isNetworkError(e)
        ? 'Pas de réseau, et aucune copie des stocks sur cet appareil. Ouvrez cette page une fois connecté pour l’enregistrer.'
        : e instanceof ApiError
          ? e.message
          : 'Erreur de chargement.',
    }
  }
}

export function StocksPage() {
  const { me } = useAuth()
  const refs = useReferentials()
  const [state, setState] = useState<StockState | null>(null)
  const [moves, setMoves] = useState<StockMovement[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [cachedAt, setCachedAt] = useState<string | null>(null)
  const online = useOnline()
  const { lastSyncAt } = useSyncState()
  const outbox = useOutbox().filter((e) => e.kind === 'create_movement')

  const [kind, setKind] = useState<Kind>('HARVEST')
  const [form, setForm] = useState({
    product_id: '',
    location_id: '',
    mov_date: today(),
    quantity: '',
    value: '',
    currency: 'EUR' as Currency,
    campaign_id: '',
    reason: '',
  })
  const moveId = useRef(crypto.randomUUID())
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)

  const apply = useCallback((r: Loaded) => {
    if ('error' in r) return setError(r.error)
    setState(r.state)
    setMoves(r.moves)
    setCachedAt(r.cachedAt)
    setError('')
  }, [])
  const load = useCallback(() => fetchStocks().then(apply), [apply])

  useEffect(() => {
    fetchStocks().then(apply)
  }, [apply, lastSyncAt]) // rechargée après chaque synchronisation

  if (!me) return null
  const canWrite = can(me, 'STOCKS:WRITE:PROJECT')
  const vc = state?.valuation_currency ?? 'EUR'
  const productName = (id: string) => refs.products.find((p) => p.id === id)
  const locationName = (id: string) => refs.locations.find((l) => l.id === id)?.name ?? '—'
  const selected = refs.products.find((p) => p.id === form.product_id)
  const openCampaigns = refs.campaigns.filter((c) => c.status === 'OPEN')
  const current = state?.balances.find((b) => b.product_id === form.product_id && b.location_id === form.location_id)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')
    const qty = parseDecimal(form.quantity)
    if (!qty) return setError('Quantité invalide.')
    const value = form.value ? parseDecimal(form.value) : null
    if (form.value && value === null) return setError('Valeur invalide.')
    const body: MovementInput & { id: string } = {
      id: moveId.current,
      kind,
      product_id: form.product_id,
      location_id: form.location_id,
      mov_date: form.mov_date,
      ...(kind === 'ADJUSTMENT' ? { counted_quantity: qty } : { quantity: qty }),
      ...(kind === 'HARVEST' && value ? { value, currency: form.currency } : {}),
      ...(kind === 'HARVEST' && form.campaign_id ? { campaign_id: form.campaign_id } : {}),
      reason: form.reason.trim() || undefined,
    }
    const done = (message: string) => {
      moveId.current = crypto.randomUUID()
      setForm({ ...form, quantity: '', value: '', reason: '' })
      setNotice(message)
    }
    // Sans réseau, sur un appareil personnel : la saisie attend dans la file d'envoi.
    // Le même identifiant est réutilisé : un envoi interrompu ne crée pas de doublon.
    const queueLocally = async () => {
      await queueMovement(body)
      done('Pas de réseau : mouvement enregistré sur cet appareil. Il sera envoyé automatiquement au retour du réseau.')
    }
    setBusy(true)
    try {
      if (!navigator.onLine && me?.personal_device) {
        await queueLocally()
        return
      }
      await api.createMovement(body)
      done('Mouvement enregistré.')
      await load()
    } catch (err) {
      if (isNetworkError(err) && me?.personal_device) await queueLocally()
      else
        setError(
          isNetworkError(err)
            ? 'Pas de réseau. Cochez « Appareil personnel » à la connexion pour pouvoir saisir hors ligne.'
            : err instanceof ApiError
              ? err.message
              : 'Une erreur est survenue.',
        )
    } finally {
      setBusy(false)
    }
  }

  async function saveThreshold(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const input = editing.value.trim()
    const v = input ? parseDecimal(input) : null
    if (input && v === null) return setError('Seuil invalide.')
    try {
      await api.setThreshold(editing.id, v)
      setEditing(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    }
  }

  const lows = state?.products.filter((p) => p.low) ?? []
  const totalValue = state?.products.reduce((s, p) => s + Number(p.value), 0) ?? 0

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Stocks</h1>
          <p className="muted">Valorisés au coût moyen pondéré, en {vc}. Les ventes et achats validés mettent à jour les stocks.</p>
          {canExport(me, 'STOCKS') && (
            <div className="head-export">
              <ExportButtons path="stocks" />
            </div>
          )}
        </div>
        <div className="card kpi compact">
          <span className="muted small">Valeur totale</span>
          <span className="metric">{formatMoney(totalValue, vc)}</span>
        </div>
      </div>

      {lows.length > 0 && (
        <p className="alert alert-warn" role="status">
          Stock bas : {lows.map((p) => `${p.product_name} (${formatQty(p.quantity)} ${p.unit})`).join(', ')}
        </p>
      )}
      {(error || refs.error) && (
        <p className="alert alert-error" role="alert">
          {error || refs.error}
        </p>
      )}
      {cachedAt && (
        <p className="muted small">
          Stocks enregistrés sur cet appareil le {formatDate(cachedAt)} à{' '}
          {new Date(cachedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} ; ils seront mis à jour au
          retour du réseau.
        </p>
      )}

      {outbox.length > 0 && (
        <section className="card table-wrap" aria-label="Mouvements en attente d’envoi">
          <h2 className="table-title">En attente d’envoi</h2>
          <p className="muted small table-note">Pas encore comptés dans les stocks ci-dessous : le serveur les applique à l’envoi.</p>
          <ul className="pending-list">
            {outbox.map((e) => {
              const mv = e.payload as MovementInput
              const p = productName(mv.product_id)
              const qty =
                mv.kind === 'ADJUSTMENT'
                  ? `compté : ${formatQty(mv.counted_quantity ?? '0')}`
                  : `${mv.kind === 'HARVEST' ? '+' : '−'}${formatQty(mv.quantity ?? '0')}`
              return (
                <li key={e.id}>
                  <div className="pending-main">
                    <span>
                      <strong>{MOVEMENT_LABELS[mv.kind]}</strong> · {p?.name ?? '—'} · {locationName(mv.location_id)}
                      <span className="muted small block">{formatDate(mv.mov_date)}</span>
                    </span>
                    <span className="num">
                      {qty} {p?.unit ?? ''}
                    </span>
                  </div>
                  {e.status === 'failed' ? (
                    <>
                      <p className="error-text small">Refusé : {e.error}</p>
                      <div className="row-actions">
                        <button type="button" className="btn btn-secondary btn-sm" disabled={!online} onClick={() => void retry(e.id)}>
                          Réessayer
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void discard(e.id)}>
                          Supprimer
                        </button>
                      </div>
                    </>
                  ) : (
                    <span className="badge badge-info">À synchroniser</span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Produit</th>
              <th className="num">Quantité</th>
              <th className="num">Valeur</th>
              <th className="num">Seuil</th>
            </tr>
          </thead>
          <tbody>
            {state?.products.map((p) => (
              <tr key={p.product_id}>
                <td>
                  {p.product_name} {p.low && <span className="badge badge-warn">Bas</span>}
                </td>
                <td className="num">
                  {formatQty(p.quantity)} {p.unit}
                </td>
                <td className="num">{formatMoney(p.value, vc)}</td>
                <td className="num">
                  {editing?.id === p.product_id ? (
                    <form className="threshold-edit" onSubmit={saveThreshold}>
                      <input
                        aria-label={`Seuil d’alerte pour ${p.product_name} (vide pour aucun)`}
                        inputMode="decimal"
                        autoFocus
                        value={editing.value}
                        onChange={(e) => setEditing({ id: p.product_id, value: e.target.value })}
                        onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                      />
                      <button type="submit" className="btn btn-secondary btn-sm">OK</button>
                    </form>
                  ) : canWrite && !cachedAt ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing({ id: p.product_id, value: p.alert_threshold ?? '' })}>
                      {p.alert_threshold ? `${formatQty(p.alert_threshold)} ${p.unit}` : 'Définir'}
                    </button>
                  ) : p.alert_threshold ? (
                    `${formatQty(p.alert_threshold)} ${p.unit}`
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
            {state && state.products.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  Aucun stock. Enregistrez une récolte ou validez un achat de produit avec un lieu de stockage.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {state && state.balances.length > 0 && (
        <section className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Produit</th>
                <th>Lieu</th>
                <th className="num">Quantité</th>
                <th className="num hide-sm">Coût moyen</th>
                <th className="num">Valeur</th>
              </tr>
            </thead>
            <tbody>
              {state.balances.map((b) => (
                <tr key={`${b.product_id}-${b.location_id}`}>
                  <td>{b.product_name}</td>
                  <td>{b.location_name}</td>
                  <td className="num">
                    {formatQty(b.quantity)} {b.unit}
                  </td>
                  <td className="num hide-sm">
                    {formatMoney(b.unit_cost, vc)}/{b.unit}
                  </td>
                  <td className="num">{formatMoney(b.value, vc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {canWrite && (
        <form className="card form" onSubmit={submit}>
          <h2>Enregistrer un mouvement</h2>
          <div className="segmented" role="radiogroup" aria-label="Type de mouvement">
            {(['HARVEST', 'LOSS', 'ADJUSTMENT'] as Kind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {MOVEMENT_LABELS[k]}
              </button>
            ))}
          </div>
          <p className="muted small">{KIND_HELP[kind]}</p>
          <div className="grid-2">
            <label className="field">
              Produit
              <select required value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })}>
                <option value="">Choisir…</option>
                {refs.products.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.unit})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Lieu
              <select required value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })}>
                <option value="">Choisir…</option>
                {refs.locations.filter((l) => l.active).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {refs.locations.length === 0 && <span className="muted small">Créez d’abord un lieu dans Paramètres.</span>}
            </label>
            <label className="field">
              Date
              <input type="date" required max={today()} value={form.mov_date} onChange={(e) => setForm({ ...form, mov_date: e.target.value })} />
            </label>
            <label className="field">
              {kind === 'ADJUSTMENT' ? 'Quantité comptée' : 'Quantité'}
              {selected ? ` (${selected.unit})` : ''}
              <input inputMode="decimal" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              {form.product_id && form.location_id && (
                <span className="muted small">
                  En stock{cachedAt ? ' (copie locale)' : ''} : {current ? `${formatQty(current.quantity)} ${current.unit}` : '0'}
                </span>
              )}
            </label>
            {kind === 'HARVEST' && (
              <>
                {openCampaigns.length > 0 && (
                  <label className="field">
                    Campagne (facultatif)
                    <select value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
                      <option value="">Aucune</option>
                      {openCampaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {refs.activities.find((a) => a.id === c.activity_id)?.name ?? '?'} — {c.name}
                        </option>
                      ))}
                    </select>
                    <span className="muted small">Sert au coût de production par unité récoltée.</span>
                  </label>
                )}
                <label className="field">
                  Valeur totale (facultatif)
                  <input inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
                </label>
                <label className="field">
                  Devise de la valeur
                  <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}>
                    {(refs.project?.currencies ?? ['EUR']).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label className="field">
              Motif{kind === 'HARVEST' ? ' (facultatif)' : ''}
              <input maxLength={500} required={kind !== 'HARVEST'} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </label>
          </div>
          {notice && <p className="alert alert-ok-inline" role="status">{notice}</p>}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !form.product_id || !form.location_id || !form.quantity}>
              {busy ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </form>
      )}

      <section className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Mouvement</th>
              <th>Produit</th>
              <th className="hide-sm">Lieu</th>
              <th className="num">Quantité</th>
              <th className="num hide-sm">Valeur</th>
              <th className="hide-sm">Motif</th>
            </tr>
          </thead>
          <tbody>
            {moves.map((m) => {
              const p = productName(m.product_id)
              return (
                <tr key={m.id}>
                  <td>{formatDate(m.mov_date)}</td>
                  <td>
                    <span className={`flow ${m.direction === 'IN' ? 'flow-in' : 'flow-out'}`}>
                      {m.direction === 'IN' ? '↗' : '↘'} {MOVEMENT_LABELS[m.kind]}
                    </span>
                  </td>
                  <td>{p?.name ?? '—'}</td>
                  <td className="hide-sm">{locationName(m.location_id)}</td>
                  <td className="num">
                    {m.direction === 'IN' ? '+' : '−'}
                    {formatQty(m.quantity)} {p?.unit ?? ''}
                  </td>
                  <td className="num hide-sm">{formatMoney(m.value, vc)}</td>
                  <td className="hide-sm ellipsis">{m.reason ?? ''}</td>
                </tr>
              )
            })}
            {moves.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  Aucun mouvement.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}
