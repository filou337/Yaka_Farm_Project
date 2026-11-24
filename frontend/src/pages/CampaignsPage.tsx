import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, can, isNetworkError, type CampaignResult, type Currency, type Results } from '../api'
import { useAuth } from '../authContext'
import { formatDate, formatMoney, formatQty, today } from '../format'
import { useReferentials } from '../useReferentials'

const NOTE_LABELS = {
  no_harvest: 'Aucune récolte rattachée',
  several_products: 'Plusieurs produits récoltés : clé de répartition à définir',
}

function unitCost(value: string, currency: Currency, unit: string): string {
  const n = Number(value)
  const digits = n !== 0 && Math.abs(n) < 1 ? 4 : currency === 'EUR' ? 2 : 0
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(n)} ${currency} / ${unit}`
}

function period(c: CampaignResult['campaign']): string {
  return c.end_date ? `du ${formatDate(c.start_date)} au ${formatDate(c.end_date)}` : `depuis le ${formatDate(c.start_date)}`
}

export function CampaignsPage() {
  const { me } = useAuth()
  const refs = useReferentials()
  const [currency, setCurrency] = useState<Currency>('EUR')
  const [data, setData] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ activity_id: '', name: '', start_date: today(), end_date: '' })
  // Action en cours de confirmation sur une campagne : clôture, ou réouverture avec motif.
  const [pending, setPending] = useState<{ id: string; action: 'close' | 'reopen'; reason: string } | null>(null)

  const load = useCallback(
    () =>
      api.results(currency).then(
        (d) => {
          setData(d)
          setError('')
        },
        (e) =>
          setError(
            isNetworkError(e)
              ? 'Les résultats se calculent sur le serveur : ils seront disponibles au retour du réseau.'
              : e instanceof ApiError
                ? e.message
                : 'Erreur de chargement.',
          ),
      ),
    [currency],
  )

  useEffect(() => {
    load()
  }, [load])

  if (!me) return null
  const canWrite = can(me, 'OPERATIONS:WRITE:PROJECT')
  const canValidate = can(me, 'OPERATIONS:VALIDATE:PROJECT')
  const m = (v: string) => formatMoney(v, currency)

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setPending(null)
      await Promise.all([load(), refs.reload()])
      setNotice(done) // après le rechargement : le message et l'état affiché concordent
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }

  function create(e: FormEvent) {
    e.preventDefault()
    void run(
      () =>
        api.createCampaign({
          activity_id: form.activity_id,
          name: form.name.trim(),
          start_date: form.start_date,
          end_date: form.end_date || null,
        }),
      'Campagne créée.',
    ).then(() => setForm((f) => ({ ...f, name: '', end_date: '' })))
  }

  function confirm(c: CampaignResult['campaign']) {
    if (!pending) return
    if (pending.action === 'close') void run(() => api.closeCampaign(c.id, c.version), `Campagne « ${c.name} » clôturée.`)
    else void run(() => api.reopenCampaign(c.id, c.version, pending.reason.trim()), `Campagne « ${c.name} » rouverte.`)
  }

  return (
    <div className="stack">
      <div>
        <p className="eyebrow">{me.project_name}</p>
        <h1>Campagnes et résultats</h1>
        <p className="muted">
          Résultat de chaque activité et de chacune de ses campagnes, sur les opérations validées. Une campagne ouverte a un résultat
          provisoire ; une fois clôturée, plus aucune saisie ne peut y être ajoutée.
        </p>
      </div>

      <div className="filters" role="group" aria-label="Affichage">
        <label className="field">
          Afficher en
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {(refs.project?.currencies ?? ['EUR']).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="alert alert-ok-inline" role="status">
          {notice}
        </p>
      )}

      {!data ? (
        error ? null : <p className="muted">Chargement…</p>
      ) : data.activities.length === 0 ? (
        <div className="card empty">
          <h2>Aucune activité</h2>
          <p className="muted">
            Créez d’abord vos activités agricoles dans <Link to="/parametres">Paramètres</Link>, puis leurs campagnes ici.
          </p>
        </div>
      ) : (
        data.activities.map((a) => (
          <section key={a.activity_id ?? 'none'} className="card campaign-group">
            <div className="campaign-group-head">
              <h2>
                {a.name}
                {!a.active && <span className="badge badge-neutral">archivée</span>}
              </h2>
              {a.campaigns.length > 0 && (
                <p className="muted small">
                  Total de l’activité : ventes {m(a.total.sales)} · achats {m(a.total.costs)} · résultat{' '}
                  <strong className="text-main">{m(a.total.net)}</strong>
                </p>
              )}
            </div>

            {a.campaigns.map((cr) => {
              const c = cr.campaign
              const isPending = pending?.id === c.id
              return (
                <article key={c.id} className="campaign" aria-label={c.name}>
                  <div className="campaign-head">
                    <div>
                      <h3>
                        <Link to={`/operations?campaign_id=${c.id}`}>{c.name}</Link>{' '}
                        <span className={`badge ${cr.provisional ? 'badge-info' : 'badge-neutral'}`}>
                          {cr.provisional ? 'Ouverte · provisoire' : 'Clôturée'}
                        </span>
                      </h3>
                      <p className="muted small">
                        {period(c)}
                        {cr.harvests.length > 0 &&
                          ` · récolté : ${cr.harvests.map((h) => `${formatQty(h.quantity)} ${h.unit} ${h.name}`).join(', ')}`}
                      </p>
                    </div>
                    {canValidate && !isPending && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setPending({ id: c.id, action: c.status === 'OPEN' ? 'close' : 'reopen', reason: '' })}
                      >
                        {c.status === 'OPEN' ? 'Clôturer' : 'Rouvrir'}
                      </button>
                    )}
                  </div>

                  {isPending && (
                    <div className="inline-confirm">
                      {pending.action === 'close' ? (
                        <p className="small">
                          Après la clôture, plus aucun achat, vente ou récolte ne pourra être rattaché à cette campagne. Elle pourra être
                          rouverte avec un motif.
                        </p>
                      ) : (
                        <label className="field">
                          Motif de la réouverture
                          <input
                            autoFocus
                            maxLength={500}
                            value={pending.reason}
                            onChange={(e) => setPending({ ...pending, reason: e.target.value })}
                          />
                        </label>
                      )}
                      <div className="actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy || (pending.action === 'reopen' && !pending.reason.trim())}
                          onClick={() => confirm(c)}
                        >
                          {pending.action === 'close' ? 'Confirmer la clôture' : 'Confirmer la réouverture'}
                        </button>
                        <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}

                  <dl className="figures">
                    <div>
                      <dt>Ventes</dt>
                      <dd>{m(cr.result.sales)}</dd>
                    </div>
                    <div>
                      <dt>Achats</dt>
                      <dd>{m(cr.result.costs)}</dd>
                    </div>
                    <div>
                      <dt>Résultat{cr.provisional ? ' provisoire' : ''}</dt>
                      <dd className="figure-main">{m(cr.result.net)}</dd>
                    </div>
                    <div>
                      <dt>Coût de production</dt>
                      <dd>
                        {cr.unit_cost !== null && cr.harvests.length === 1 ? (
                          unitCost(cr.unit_cost, currency, cr.harvests[0].unit)
                        ) : (
                          <span className="muted small">{cr.unit_cost_note ? NOTE_LABELS[cr.unit_cost_note] : '—'}</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </article>
              )
            })}

            {(a.outside_campaigns.operations > 0 || a.campaigns.length === 0) && (
              <article className="campaign">
                <h3 className="muted">{a.activity_id ? (a.campaigns.length ? 'Hors campagne' : 'Aucune campagne') : 'Opérations sans activité'}</h3>
                <dl className="figures">
                  <div>
                    <dt>Ventes</dt>
                    <dd>{m(a.outside_campaigns.sales)}</dd>
                  </div>
                  <div>
                    <dt>Achats</dt>
                    <dd>{m(a.outside_campaigns.costs)}</dd>
                  </div>
                  <div>
                    <dt>Résultat</dt>
                    <dd className="figure-main">{m(a.outside_campaigns.net)}</dd>
                  </div>
                </dl>
              </article>
            )}
          </section>
        ))
      )}

      {canWrite && (
        <form className="card form" onSubmit={create}>
          <h2>Nouvelle campagne</h2>
          <div className="grid-2">
            <label className="field">
              Activité
              <select required value={form.activity_id} onChange={(e) => setForm({ ...form, activity_id: e.target.value })}>
                <option value="">Choisir…</option>
                {refs.activities
                  .filter((a) => a.active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Nom
              <input
                required
                maxLength={120}
                placeholder="Saison des pluies 2026"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="field">
              Début
              <input type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </label>
            <label className="field">
              Fin prévue (facultatif)
              <input
                type="date"
                min={form.start_date}
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              />
            </label>
          </div>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !form.activity_id || !form.name.trim()}>
              Créer la campagne
            </button>
          </div>
        </form>
      )}

      <p className="muted small">
        Résultat = ventes − achats validés (hors variation de stock, amortissements et apports). Coût de production = achats de la
        campagne ÷ quantité récoltée, calculé quand un seul produit est récolté. Pour rattacher une récolte à une campagne, choisissez-la
        dans Stocks › Récolte. Conversion à la parité fixe 1 EUR = 655,957 FCFA.
      </p>
    </div>
  )
}
