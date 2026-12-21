import { useMemo, useState, type FormEvent } from 'react'
import { renderSVG } from 'uqr'
import { Link } from 'react-router-dom'
import { api, ApiError, can, type Currency } from '../api'
import { useAuth } from '../authContext'
import { formatDate, formatMoney, parseDecimal, today } from '../format'
import { useReferentials } from '../useReferentials'

function useAction(reload: () => Promise<void>) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<unknown>, done?: () => void) {
    setError('')
    setBusy(true)
    try {
      await fn()
      await reload()
      done?.()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }
  return { error, busy, run }
}

function ShareCard() {
  const url = `${window.location.origin}/inscription`
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 2 }))}`, [url])
  const [status, setStatus] = useState('')

  async function share() {
    if (navigator.share) return navigator.share({ title: 'Yaka Farm', text: 'Rejoins Yaka Farm :', url }).catch(() => undefined)
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Lien copié')
    } catch {
      setStatus('Copie impossible : sélectionnez le lien ci-dessus')
    }
  }

  return (
    <section className="card form">
      <h2>Partager l’appli</h2>
      <p className="muted small">Faites scanner ce QR code : il ouvre la page « Créer un compte ». Chaque demande est validée par un administrateur.</p>
      <img src={qr} alt={`QR code vers ${url}`} width={200} height={200} className="share-qr" />
      <p className="small">
        <a href={url}>{url}</a>
      </p>
      <div className="actions start">
        <button type="button" className="btn btn-secondary" onClick={() => void share()}>
          Partager le lien
        </button>
        {status && (
          <span className="muted small" role="status">
            {status}
          </span>
        )}
      </div>
    </section>
  )
}

export function SettingsPage() {
  const { me } = useAuth()
  const refs = useReferentials()
  const { error, busy, run } = useAction(refs.reload)

  const [account, setAccount] = useState({ name: '', currency: 'EUR' as Currency, opening_balance: '0', opening_date: today() })
  const [activity, setActivity] = useState('')
  const [product, setProduct] = useState({ name: '', unit: 'kg' })
  const [location, setLocation] = useState('')

  if (!me) return null
  if (!can(me, 'OPERATIONS:READ:SELF')) {
    return (
      <div className="stack">
        <div className="page-head">
          <h1>Paramètres</h1>
        </div>
        <ShareCard />
      </div>
    )
  }
  const isPrincipal = me.profile === 'PRINCIPAL_ADMIN'
  const canFinance = can(me, 'FINANCE:WRITE:PROJECT')
  const canOps = can(me, 'OPERATIONS:WRITE:PROJECT')
  const canStocks = can(me, 'STOCKS:WRITE:PROJECT')
  const cfa = refs.project?.cfa_currency ?? null

  function submitAccount(e: FormEvent) {
    e.preventDefault()
    const opening = parseDecimal(account.opening_balance)
    if (opening === null) return
    void run(() => api.createAccount({ ...account, opening_balance: opening }), () =>
      setAccount({ name: '', currency: account.currency, opening_balance: '0', opening_date: today() }),
    )
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Paramètres</h1>
          <p className="muted">Devise, caisses, activités et produits utilisés dans les opérations.</p>
        </div>
        {can(me, 'IMPORTS:WRITE:PROJECT') && (
          <Link to="/import" className="btn btn-secondary">
            Importer un fichier Excel / CSV
          </Link>
        )}
      </div>

      {(error || refs.error) && (
        <p className="alert alert-error" role="alert">
          {error || refs.error}
        </p>
      )}

      <ShareCard />

      <section className="card form">
        <h2>Franc CFA du projet</h2>
        <p className="muted small">
          Le code dépend du pays : XOF pour l’Afrique de l’Ouest (Sénégal, Côte d’Ivoire, Mali, Burkina Faso…), XAF pour l’Afrique
          centrale (Cameroun, Gabon, Congo…). 1 EUR = 655,957 FCFA dans les deux cas.
        </p>
        {isPrincipal ? (
          <div className="actions start">
            {(['XOF', 'XAF'] as Currency[]).map((c) => (
              <button key={c} type="button" className={`btn ${cfa === c ? 'btn-primary' : 'btn-secondary'}`} disabled={busy || cfa === c} onClick={() => run(() => api.setCfaCurrency(c))}>
                {c}
              </button>
            ))}
          </div>
        ) : (
          <p>{cfa ?? 'Pas encore choisi par l’administrateur principal.'}</p>
        )}
      </section>

      <section className="card form">
        <h2>Caisses et comptes</h2>
        {refs.accounts.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Devise</th>
                  <th>Ouverture</th>
                  <th className="num">Solde</th>
                </tr>
              </thead>
              <tbody>
                {refs.accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="cell-wrap">{a.name}</td>
                    <td>{a.currency}</td>
                    <td>{formatDate(a.opening_date)}</td>
                    <td className="num">{a.balance !== null ? formatMoney(a.balance, a.currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canFinance && (
          <form className="form-inline" onSubmit={submitAccount}>
            <label className="field">
              Nom
              <input required maxLength={120} placeholder="Caisse terrain" value={account.name} onChange={(e) => setAccount({ ...account, name: e.target.value })} />
            </label>
            <label className="field">
              Devise
              <select value={account.currency} onChange={(e) => setAccount({ ...account, currency: e.target.value as Currency })}>
                {(refs.project?.currencies ?? ['EUR']).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Solde d’ouverture
              <input inputMode="decimal" value={account.opening_balance} onChange={(e) => setAccount({ ...account, opening_balance: e.target.value })} />
            </label>
            <label className="field">
              Date d’ouverture
              <input type="date" required value={account.opening_date} onChange={(e) => setAccount({ ...account, opening_date: e.target.value })} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy || !account.name.trim() || parseDecimal(account.opening_balance) === null}>
              Ajouter
            </button>
          </form>
        )}
      </section>

      <div className="grid-2">
        <section className="card form">
          <h2>Activités agricoles</h2>
          <ul className="chips">
            {refs.activities.map((a) => (
              <li key={a.id}>{a.name}</li>
            ))}
            {refs.activities.length === 0 && <li className="muted">Aucune activité</li>}
          </ul>
          {canOps && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => api.createActivity(activity), () => setActivity('')) }}>
              <label className="field grow">
                <span className="sr-only">Nouvelle activité</span>
                <input required maxLength={120} placeholder="Maraîchage, élevage…" value={activity} onChange={(e) => setActivity(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-secondary" disabled={busy || !activity.trim()}>
                Ajouter
              </button>
            </form>
          )}
        </section>

        <section className="card form">
          <h2>Produits</h2>
          <ul className="chips">
            {refs.products.map((p) => (
              <li key={p.id}>
                {p.name} <span className="muted">({p.unit})</span>
              </li>
            ))}
            {refs.products.length === 0 && <li className="muted">Aucun produit</li>}
          </ul>
          {canOps && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => api.createProduct(product.name, product.unit), () => setProduct({ ...product, name: '' })) }}>
              <label className="field grow">
                <span className="sr-only">Nom du produit</span>
                <input required maxLength={120} placeholder="Tomates" value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} />
              </label>
              <label className="field unit">
                <span className="sr-only">Unité</span>
                <input required maxLength={20} placeholder="kg" value={product.unit} onChange={(e) => setProduct({ ...product, unit: e.target.value })} />
              </label>
              <button type="submit" className="btn btn-secondary" disabled={busy || !product.name.trim() || !product.unit.trim()}>
                Ajouter
              </button>
            </form>
          )}
        </section>
      </div>

      <section className="card form">
        <h2>Lieux de stockage</h2>
        <ul className="chips">
          {refs.locations.map((l) => (
            <li key={l.id}>{l.name}</li>
          ))}
          {refs.locations.length === 0 && <li className="muted">Aucun lieu</li>}
        </ul>
        {canStocks && (
          <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => api.createLocation(location), () => setLocation('')) }}>
            <label className="field grow">
              <span className="sr-only">Nouveau lieu</span>
              <input required maxLength={120} placeholder="Magasin, champ nord…" value={location} onChange={(e) => setLocation(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-secondary" disabled={busy || !location.trim()}>
              Ajouter
            </button>
          </form>
        )}
      </section>
    </div>
  )
}
