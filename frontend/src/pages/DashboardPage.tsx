import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError, can, isNetworkError, PROFILE_LABELS, type Currency, type Dashboard } from '../api'
import { useAuth } from '../authContext'
import { MonthlyChart, type MonthPoint } from '../components/MonthlyChart'
import { formatDate, formatMoney, today } from '../format'
import { useReferentials } from '../useReferentials'

type Period = 'month' | 'quarter' | 'year' | 'all'
const PERIODS: Record<Period, string> = { month: 'Ce mois', quarter: '3 derniers mois', year: 'Cette année', all: 'Tout' }

function periodStart(p: Period, to: string): string | undefined {
  const [y, m] = to.split('-').map(Number)
  if (p === 'month') return `${to.slice(0, 7)}-01`
  if (p === 'quarter') {
    const d = new Date(Date.UTC(y, m - 3, 1))
    return d.toISOString().slice(0, 10)
  }
  if (p === 'year') return `${y}-01-01`
  return undefined
}

/** Complète les mois sans opération pour un axe régulier. */
function fillMonths(points: MonthPoint[], from: string | undefined, to: string): MonthPoint[] {
  if (points.length === 0) return []
  const start = (from ?? points[0].month).slice(0, 7)
  const end = to.slice(0, 7)
  const byMonth = new Map(points.map((p) => [p.month, p]))
  const out: MonthPoint[] = []
  let [y, m] = start.split('-').map(Number)
  while (`${y}-${String(m).padStart(2, '0')}` <= end && out.length < 60) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    out.push(byMonth.get(key) ?? { month: key, sales: 0, purchases: 0 })
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

export function DashboardPage() {
  const { me } = useAuth()
  if (!me) return null
  if (!can(me, 'REPORTS:READ:PROJECT')) return <PersonalHome />
  return <ProjectDashboard />
}

function PersonalHome() {
  const { me } = useAuth()
  if (!me) return null
  return (
    <div className="stack">
      <div>
        <p className="eyebrow">{me.project_name}</p>
        <h1>Bonjour {me.display_name}</h1>
        <p className="muted">{PROFILE_LABELS[me.profile]}</p>
      </div>
      <div className="card empty">
        <h2>Vos apports et investissements</h2>
        <p className="muted">
          Le suivi de vos apports personnels sera disponible ici dès que leurs règles auront été validées par le projet.
        </p>
      </div>
    </div>
  )
}

function ProjectDashboard() {
  const { me } = useAuth()
  const refs = useReferentials()
  const [params, setParams] = useSearchParams()
  const period = (params.get('periode') as Period) || 'year'
  const currency = (params.get('devise') as Currency) || 'EUR'
  const activity = params.get('activite') ?? ''
  const to = today()
  const from = periodStart(period, to)

  const [data, setData] = useState<Dashboard | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .dashboard({ currency, from, to, activity_id: activity || undefined })
      .then((d) => {
        setData(d)
        setError('')
      })
      .catch((e) =>
        setError(
          isNetworkError(e)
            ? 'Le tableau de bord se calcule sur le serveur : il sera disponible au retour du réseau. Vous pouvez saisir des opérations hors ligne.'
            : e instanceof ApiError
              ? e.message
              : 'Erreur de chargement.',
        ),
      )
  }, [currency, from, to, activity])

  const months = useMemo(
    () =>
      data
        ? fillMonths(
            data.by_month.map((m) => ({ month: m.month, sales: Number(m.sales), purchases: Number(m.purchases) })),
            data.date_from ?? undefined,
            data.date_to,
          )
        : [],
    [data],
  )

  function set(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  if (!me) return null
  const currencies = refs.project?.currencies ?? ['EUR']
  const canValidate = can(me, 'OPERATIONS:VALIDATE:PROJECT')
  const m = (v: string | number) => formatMoney(v, currency)

  return (
    <div className="stack">
      <div>
        <p className="eyebrow">{me.project_name}</p>
        <h1>Tableau de bord</h1>
      </div>

      <div className="filters" role="group" aria-label="Filtres du tableau de bord">
        <label className="field">
          Période
          <select value={period} onChange={(e) => set('periode', e.target.value)}>
            {(Object.keys(PERIODS) as Period[]).map((p) => (
              <option key={p} value={p}>
                {PERIODS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Activité
          <select value={activity} onChange={(e) => set('activite', e.target.value)}>
            <option value="">Toutes</option>
            {refs.activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Afficher en
          <select value={currency} onChange={(e) => set('devise', e.target.value)}>
            {currencies.map((c) => (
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

      {data && canValidate && data.pending_validation > 0 && (
        <Link to="/operations?status=SUBMITTED" className="alert alert-info alert-link">
          {data.pending_validation} opération{data.pending_validation > 1 ? 's' : ''} à valider →
        </Link>
      )}
      {data && data.low_stock_count ? (
        <Link to="/stocks" className="alert alert-warn alert-link">
          {data.low_stock_count} produit{data.low_stock_count > 1 ? 's' : ''} en stock bas →
        </Link>
      ) : null}

      {!data ? (
        error ? null : <p className="muted">Chargement…</p>
      ) : (
        <>
          <div className="kpis">
            <div className="card kpi">
              <span className="muted small">Ventes</span>
              <span className="metric">{m(data.totals.sales)}</span>
              <span className="muted small">{from ? `depuis le ${formatDate(from)}` : 'depuis le début'}</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Achats et dépenses</span>
              <span className="metric">{m(data.totals.purchases)}</span>
              <span className="muted small">{from ? `depuis le ${formatDate(from)}` : 'depuis le début'}</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Solde des opérations</span>
              <span className="metric">{m(data.totals.net)}</span>
              <span className="muted small">Ventes − achats (hors stocks et apports)</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Trésorerie</span>
              <span className="metric">{m(data.treasury_total)}</span>
              <span className="muted small">au {formatDate(data.date_to)}, toutes caisses</span>
            </div>
            {data.stock_value !== null && (
              <Link to="/stocks" className="card kpi kpi-link">
                <span className="muted small">Valeur des stocks</span>
                <span className="metric">{m(data.stock_value)}</span>
                <span className="muted small">au coût moyen</span>
              </Link>
            )}
          </div>

          {months.length > 0 ? (
            <div className="card">
              <MonthlyChart data={months} currency={currency} />
            </div>
          ) : (
            <div className="card empty">
              <h2>Pas encore d’opération validée</h2>
              <p className="muted">Les graphiques apparaîtront dès la première vente ou le premier achat validé sur la période.</p>
            </div>
          )}

          <div className="grid-2 grid-wide">
            {data.by_activity.length > 0 && (
              <section className="card table-wrap">
                <h2 className="table-title">
                  Par activité{' '}
                  <Link to="/campagnes" className="small">
                    Résultats par campagne →
                  </Link>
                </h2>
                <table>
                  <thead>
                    <tr>
                      <th>Activité</th>
                      <th className="num">Ventes</th>
                      <th className="num">Achats</th>
                      <th className="num">Solde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.by_activity.map((a) => (
                      <tr key={a.activity_id ?? 'none'}>
                        <td className="cell-wrap">{a.name}</td>
                        <td className="num">{m(a.sales)}</td>
                        <td className="num">{m(a.purchases)}</td>
                        <td className="num">{m(a.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
            {data.treasury.length > 0 && (
              <section className="card table-wrap">
                <h2 className="table-title">Caisses et comptes</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Compte</th>
                      <th className="num">Solde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.treasury.map((t) => (
                      <tr key={t.account_id}>
                        <td className="cell-wrap">{t.name}</td>
                        <td className="num">
                          {formatMoney(t.balance, t.currency)}
                          {t.currency !== currency && <span className="muted small block">≈ {m(t.converted)}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
          {data.by_currency.length > 1 && (
            <p className="muted small">
              Montants d’origine :{' '}
              {data.by_currency.map((c) => `ventes ${formatMoney(c.sales, c.currency)}, achats ${formatMoney(c.purchases, c.currency)}`).join(' · ')}.
              Conversion à la parité fixe 1 EUR = 655,957 FCFA.
            </p>
          )}
        </>
      )}
    </div>
  )
}
