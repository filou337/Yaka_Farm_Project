import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  api, ApiError, can, canExport, TRANSFER_STATUS_LABELS, TYPE_LABELS, type Ledger, type MemberAccount, type MemberTotals, type Operation,
  type Transfer, type TransferStatus, type TreasuryAccount,
} from '../api'
import { useAuth } from '../authContext'
import { ExportButtons } from '../components/ExportButtons'
import { StatusBadge } from '../components/StatusBadge'
import { convertHint, formatDate, formatMoney, parseDecimal, today } from '../format'

/* Espace Comptes et finances : caisses et journaux, transferts internes, comptes des membres.
   Consultation en ligne uniquement : ces données ne sont pas copiées sur l'appareil. */

type Tab = 'caisses' | 'transferts' | 'membres'

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Une erreur est survenue.')

export function FinancesPage() {
  const { me } = useAuth()
  const [params, setParams] = useSearchParams()
  if (!me) return null
  const all = can(me, 'FINANCE:READ:PROJECT')
  const tabs: { id: Tab; label: string }[] = all
    ? [
        { id: 'caisses', label: 'Caisses' },
        { id: 'transferts', label: 'Transferts' },
        { id: 'membres', label: 'Membres' },
      ]
    : [{ id: 'membres', label: 'Mon compte' }]
  const asked = params.get('vue') as Tab | null
  const tab = tabs.find((t) => t.id === asked)?.id ?? tabs[0].id

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{all ? 'Comptes et finances' : 'Mon compte'}</h1>
          <p className="muted">
            {all
              ? 'Soldes et journaux des caisses, transferts entre caisses et comptes de chaque membre. Seules les écritures validées comptent.'
              : 'Ce que vous avez payé et réalisé pour le projet.'}
          </p>
        </div>
      </div>
      {tabs.length > 1 && (
        <div className="segmented" role="tablist" aria-label="Rubriques">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'active' : ''}
              onClick={() => setParams({ vue: t.id }, { replace: true })}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tab === 'caisses' && <AccountsTab />}
      {tab === 'transferts' && <TransfersTab />}
      {tab === 'membres' && <MembersTab />}
    </div>
  )
}

// ---------------------------------------------------------------- Caisses

function useAccounts() {
  const [accounts, setAccounts] = useState<TreasuryAccount[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => api.accounts().then(setAccounts, (e) => setError(errorText(e))), [])
  useEffect(() => {
    load()
  }, [load])
  return { accounts, error, reload: load }
}

function AccountsTab() {
  const { me } = useAuth()
  const { accounts, error } = useAccounts()
  if (error) return <p className="alert alert-error" role="alert">{error}</p>
  if (!accounts) return <p className="muted">Chargement…</p>
  if (accounts.length === 0)
    return (
      <div className="card empty">
        <h2>Aucune caisse</h2>
        <p className="muted">
          Créez une caisse ou un compte dans les <Link to="/parametres">paramètres</Link>.
        </p>
      </div>
    )
  return (
    <>
      <div className="kpis">
        {accounts.map((a) => (
          <Link key={a.id} to={`/finances/caisses/${a.id}`} className="card kpi kpi-link">
            <span className="muted small">
              {a.name}
              {!a.active && ' · archivé'}
            </span>
            <span className="metric">{a.balance !== null ? formatMoney(a.balance, a.currency) : '—'}</span>
            <span className="muted small">{a.balance !== null ? convertHint(a.balance, a.currency, null) ?? 'Voir le journal →' : ''}</span>
          </Link>
        ))}
      </div>
      {me && can(me, 'FINANCE:WRITE:PROJECT') && (
        <p className="muted small">
          Pour ajouter une caisse ou un compte, passez par les <Link to="/parametres">paramètres</Link>.
        </p>
      )}
    </>
  )
}

export function LedgerPage() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const navigate = useNavigate()
  const [period, setPeriod] = useState({ from: `${today().slice(0, 4)}-01-01`, to: today() })
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    api.ledger(id, period).then(
      (l) => live && (setLedger(l), setError('')),
      (e) => live && setError(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [id, period])

  if (!me) return null
  const opsLink = can(me, 'OPERATIONS:READ:PROJECT')
  const cur = ledger?.currency ?? 'EUR'

  return (
    <div className="stack">
      <div>
        <Link to="/finances?vue=caisses" className="btn btn-ghost back">
          ← Caisses
        </Link>
        <h1>{ledger?.account_name ?? 'Journal de caisse'}</h1>
        <p className="muted">Écritures validées, par date de règlement. Le solde est recalculé après chaque ligne.</p>
      </div>
      <div className="filters">
        <label className="field">
          Du
          <input type="date" value={period.from} max={period.to} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
        </label>
        <label className="field">
          Au
          <input type="date" value={period.to} min={period.from} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
        </label>
      </div>
      {canExport(me, 'FINANCE') && <ExportButtons path={`ledger/${id}`} params={period} label="Exporter le journal" />}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {ledger && (
        <>
          <div className="kpis kpis-compact">
            <div className="card kpi">
              <span className="muted small">Solde au {ledger.date_from ? formatDate(ledger.date_from) : 'début'}</span>
              <span className="metric">{formatMoney(ledger.opening, cur)}</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Entrées</span>
              <span className="metric flow-in">+&nbsp;{formatMoney(ledger.total_in, cur)}</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Sorties</span>
              <span className="metric flow-out">−&nbsp;{formatMoney(ledger.total_out, cur)}</span>
            </div>
            <div className="card kpi">
              <span className="muted small">Solde au {formatDate(ledger.date_to)}</span>
              <span className="metric">{formatMoney(ledger.closing, cur)}</span>
            </div>
          </div>
          {ledger.lines.length === 0 ? (
            <div className="card empty">
              <h2>Aucune écriture sur la période</h2>
              <p className="muted">Les ventes, achats et transferts validés apparaîtront ici.</p>
            </div>
          ) : (
            <div className="card table-wrap">
              <table className="table-click ledger-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="hide-sm">Libellé</th>
                    <th className="num hide-sm">Entrée</th>
                    <th className="num hide-sm">Sortie</th>
                    <th className="num show-sm">Montant</th>
                    <th className="num">Solde</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.lines.map((l) => {
                    const target = l.operation_id && opsLink ? `/operations/${l.operation_id}` : l.transfer_id ? '/finances?vue=transferts' : null
                    return (
                      <tr
                        key={l.entry_id}
                        tabIndex={target ? 0 : undefined}
                        onClick={() => target && navigate(target)}
                        onKeyDown={(e) => target && e.key === 'Enter' && navigate(target)}
                      >
                        <td>
                          {formatDate(l.paid_on)}
                          <span className="ledger-label show-sm">{l.label}</span>
                        </td>
                        <td className="ellipsis hide-sm">{l.label}</td>
                        <td className="num flow-in hide-sm">{l.direction === 'IN' ? formatMoney(l.amount, cur) : ''}</td>
                        <td className="num flow-out hide-sm">{l.direction === 'OUT' ? formatMoney(l.amount, cur) : ''}</td>
                        <td className={`num show-sm ${l.direction === 'IN' ? 'flow-in' : 'flow-out'}`}>
                          {l.direction === 'IN' ? '+' : '−'}{'\u00a0'}{formatMoney(l.amount, cur)}
                        </td>
                        <td className="num">{formatMoney(l.balance, cur)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Transferts

const TRANSFER_TONE: Record<TransferStatus, string> = {
  SUBMITTED: 'badge-info',
  VALIDATED: 'badge-ok',
  REJECTED: 'badge-error',
  CANCELLED: 'badge-neutral',
}

function TransfersTab() {
  const { me } = useAuth()
  const { accounts, error: accError, reload: reloadAccounts } = useAccounts()
  const [transfers, setTransfers] = useState<Transfer[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ from: '', to: '', amount: '', date: today(), note: '' })
  const [validateNow, setValidateNow] = useState(true)
  const [deciding, setDeciding] = useState<{ t: Transfer; mode: 'reject' | 'cancel'; reason: string } | null>(null)

  const load = useCallback(() => api.transfers().then(setTransfers, (e) => setError(errorText(e))), [])
  useEffect(() => {
    load()
  }, [load])

  if (!me) return null
  const canWrite = can(me, 'FINANCE:WRITE:PROJECT')
  const canValidate = can(me, 'FINANCE:VALIDATE:PROJECT')
  const active = (accounts ?? []).filter((a) => a.active)
  const byId = (id: string) => accounts?.find((a) => a.id === id)
  const src = byId(form.from)
  const dst = byId(form.to)
  const amount = parseDecimal(form.amount)
  const preview =
    src && dst && amount && src.currency !== dst.currency
      ? convertHint(amount, src.currency, dst.currency)
      : src && dst && amount
        ? `≈ ${formatMoney(amount, dst.currency)}`
        : null

  async function refresh() {
    await Promise.all([load(), reloadAccounts()])
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')
    if (!amount) return setError('Montant invalide.')
    setBusy(true)
    try {
      const t = await api.createTransfer({ from_account_id: form.from, to_account_id: form.to, amount_sent: amount, transfer_date: form.date, note: form.note.trim() || null })
      if (canValidate && validateNow) {
        await api.validateTransfer(t.id, t.version)
        setNotice('Transfert enregistré et validé : les soldes sont à jour.')
      } else {
        setNotice('Transfert enregistré. Il modifiera les soldes une fois validé.')
      }
      setForm({ ...form, amount: '', note: '' })
      await refresh()
    } catch (err) {
      setError(errorText(err))
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function act(run: () => Promise<unknown>, done: string) {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await run()
      setDeciding(null)
      setNotice(done)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
      await refresh()
    }
  }

  return (
    <>
      {canWrite && (
        <form className="card form form-inline" onSubmit={submit}>
          <h2>Nouveau transfert entre caisses</h2>
          <label className="field">
            Depuis
            <select required value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })}>
              <option value="">Choisir…</option>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Vers
            <select required value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })}>
              <option value="">Choisir…</option>
              {active
                .filter((a) => a.id !== form.from)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            Montant envoyé{src ? ` (${src.currency})` : ''}
            <input inputMode="decimal" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" />
          </label>
          <label className="field">
            Date
            <input type="date" required value={form.date} max={today()} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label className="field full">
            Note (facultatif)
            <input value={form.note} maxLength={500} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ex. envoi pour la campagne de semis" />
          </label>
          <div className="transfer-foot">
            <p className="muted small">
              {preview ? <>Montant reçu : <strong>{preview}</strong>. </> : null}
              Entre l’euro et le franc CFA, la parité fixe s’applique (1 EUR = 655,957 FCFA). Enregistrez les frais d’envoi comme un achat séparé.
            </p>
            {canValidate && (
              <label className="check">
                <input type="checkbox" checked={validateNow} onChange={(e) => setValidateNow(e.target.checked)} />
                Valider tout de suite
              </label>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || !form.from || !form.to || !form.amount}>
              Enregistrer le transfert
            </button>
          </div>
        </form>
      )}

      {(error || accError) && <p className="alert alert-error" role="alert">{error || accError}</p>}
      {notice && <p className="alert alert-ok-inline" role="status">{notice}</p>}

      {deciding && (
        <form
          className="card form alert-panel"
          onSubmit={(e) => {
            e.preventDefault()
            const { t, mode, reason } = deciding
            void act(
              () => (mode === 'reject' ? api.rejectTransfer(t.id, t.version, reason) : api.cancelTransfer(t.id, t.version, reason)),
              mode === 'reject' ? 'Transfert refusé.' : 'Transfert annulé : deux écritures inverses ont été ajoutées.',
            )
          }}
        >
          <h2>{deciding.mode === 'reject' ? 'Refuser ce transfert' : 'Annuler ce transfert validé'}</h2>
          {deciding.mode === 'cancel' && (
            <p className="muted small">L’historique reste intact : deux écritures de compensation, datées d’aujourd’hui, remettent les soldes en place.</p>
          )}
          <label className="field">
            Motif
            <input required autoFocus maxLength={500} value={deciding.reason} onChange={(e) => setDeciding({ ...deciding, reason: e.target.value })} />
          </label>
          <div className="actions start">
            <button type="submit" className="btn btn-danger" disabled={busy || !deciding.reason.trim()}>
              {deciding.mode === 'reject' ? 'Refuser' : 'Annuler le transfert'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setDeciding(null)}>
              Retour
            </button>
          </div>
        </form>
      )}

      {transfers && transfers.length > 0 && canExport(me, 'FINANCE') && <ExportButtons path="transfers" label="Exporter les transferts" />}
      {transfers === null ? (
        <p className="muted">Chargement…</p>
      ) : transfers.length === 0 ? (
        <div className="card empty">
          <h2>Aucun transfert</h2>
          <p className="muted">Un transfert déplace de l’argent d’une caisse à une autre, sans compter comme une vente ni un achat.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Trajet</th>
                <th className="num">Envoyé</th>
                <th className="num hide-sm">Reçu</th>
                <th>État</th>
                {canValidate && <th className="num">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {transfers.map((t) => {
                const a = byId(t.from_account_id)
                const b = byId(t.to_account_id)
                return (
                  <tr key={t.id}>
                    <td>{formatDate(t.transfer_date)}</td>
                    <td className="ellipsis" title={t.reason ?? t.note ?? ''}>
                      {a?.name ?? '?'} → {b?.name ?? '?'}
                      {(t.reason || t.note) && <span className="muted small block">{t.reason ? `Motif : ${t.reason}` : t.note}</span>}
                    </td>
                    <td className="num">{a ? formatMoney(t.amount_sent, a.currency) : t.amount_sent}</td>
                    <td className="num hide-sm">{b ? formatMoney(t.amount_received, b.currency) : t.amount_received}</td>
                    <td>
                      <span className={`badge ${TRANSFER_TONE[t.status]}`}>{TRANSFER_STATUS_LABELS[t.status]}</span>
                    </td>
                    {canValidate && (
                      <td className="num">
                        <span className="row-actions">
                          {t.status === 'SUBMITTED' && (
                            <>
                              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act(() => api.validateTransfer(t.id, t.version), 'Transfert validé.')}>
                                Valider
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setDeciding({ t, mode: 'reject', reason: '' })}>
                                Refuser
                              </button>
                            </>
                          )}
                          {t.status === 'VALIDATED' && (
                            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setDeciding({ t, mode: 'cancel', reason: '' })}>
                              Annuler
                            </button>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Comptes des membres

function amounts(totals: MemberTotals[], key: 'funded' | 'sales' | 'purchases'): string {
  const parts = totals.filter((t) => Number(t[key]) !== 0).map((t) => formatMoney(t[key], t.currency))
  return parts.length ? parts.join(' · ') : '—'
}

function MembersTab() {
  const { me } = useAuth()
  const navigate = useNavigate()
  const [rows, setRows] = useState<MemberAccount[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api.memberAccounts().then(setRows, (e) => setError(errorText(e)))
  }, [])

  if (error) return <p className="alert alert-error" role="alert">{error}</p>
  if (!rows) return <p className="muted">Chargement…</p>
  if (rows.length === 0)
    return (
      <div className="card empty">
        <h2>Aucun compte</h2>
        <p className="muted">Votre compte n’est rattaché à aucune personne du projet.</p>
      </div>
    )
  return (
    <>
      {me && canExport(me, 'FINANCE') && <ExportButtons path="members" label="Exporter les comptes" />}
      <div className="card table-wrap">
        <table className="table-click">
          <thead>
            <tr>
              <th>Membre</th>
              <th className="num">A payé</th>
              <th className="num hide-sm">Ventes réalisées</th>
              <th className="num hide-sm">Achats réalisés</th>
              <th className="num">En attente</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.participant_id}
                tabIndex={0}
                onClick={() => navigate(`/finances/membres/${r.participant_id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/finances/membres/${r.participant_id}`)}
              >
                <td>
                  {r.display_name}
                  {r.is_me && <span className="muted small"> (moi)</span>}
                </td>
                <td className="num">{amounts(r.totals, 'funded')}</td>
                <td className="num hide-sm">{amounts(r.totals, 'sales')}</td>
                <td className="num hide-sm">{amounts(r.totals, 'purchases')}</td>
                <td className="num">{r.pending_count || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        « A payé » : achats réglés personnellement par le membre (financeur). « Réalisé » : opérations dont il est l’exécutant. Les apports
        personnels arriveront avec la décision sur leurs règles.
      </p>
    </>
  )
}

export function MemberAccountPage() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const navigate = useNavigate()
  const [account, setAccount] = useState<MemberAccount | null>(null)
  const [ops, setOps] = useState<Operation[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.memberAccounts(), api.memberOperations(id)]).then(
      ([accounts, list]) => {
        setAccount(accounts.find((a) => a.participant_id === id) ?? null)
        setOps(list)
      },
      (e) => setError(errorText(e)),
    )
  }, [id])

  if (!me) return null
  const opsLink = can(me, 'OPERATIONS:READ:PROJECT')
  const back = can(me, 'FINANCE:READ:PROJECT') ? '/finances?vue=membres' : '/finances'

  return (
    <div className="stack">
      <div>
        <Link to={back} className="btn btn-ghost back">
          ← Comptes des membres
        </Link>
        <h1>{account?.display_name ?? 'Compte'}</h1>
      </div>
      {account && (canExport(me, 'FINANCE') || (account.is_me && can(me, 'FINANCE:EXPORT:SELF'))) && (
        <ExportButtons path={`members/${id}`} label="Exporter ce compte" />
      )}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {account && (
        <div className="kpis kpis-compact">
          <div className="card kpi">
            <span className="muted small">Payé personnellement</span>
            <span className="metric">{amounts(account.totals, 'funded')}</span>
          </div>
          <div className="card kpi">
            <span className="muted small">Ventes réalisées</span>
            <span className="metric">{amounts(account.totals, 'sales')}</span>
          </div>
          <div className="card kpi">
            <span className="muted small">Achats réalisés</span>
            <span className="metric">{amounts(account.totals, 'purchases')}</span>
          </div>
        </div>
      )}
      {ops && ops.length === 0 && (
        <div className="card empty">
          <h2>Aucune opération</h2>
          <p className="muted">Aucune vente ni aucun achat n’est encore rattaché à cette personne.</p>
        </div>
      )}
      {ops && ops.length > 0 && (
        <div className="card table-wrap">
          <table className={opsLink ? 'table-click' : ''}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Rôle</th>
                <th className="hide-sm">Libellé</th>
                <th className="num">Montant</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {ops.map((op) => {
                const roles = [op.funder_id === id && 'A payé', op.executor_id === id && 'A réalisé'].filter(Boolean).join(' · ')
                return (
                  <tr
                    key={op.id}
                    tabIndex={opsLink ? 0 : undefined}
                    onClick={() => opsLink && navigate(`/operations/${op.id}`)}
                    onKeyDown={(e) => opsLink && e.key === 'Enter' && navigate(`/operations/${op.id}`)}
                  >
                    <td>{formatDate(op.op_date)}</td>
                    <td>
                      <span className={`flow ${op.type === 'SALE' ? 'flow-in' : 'flow-out'}`}>
                        {op.type === 'SALE' ? '↗' : '↘'} {TYPE_LABELS[op.type]}
                      </span>
                    </td>
                    <td>{roles}</td>
                    <td className="ellipsis hide-sm">{op.counterparty || op.category || op.lines[0]?.label || ''}</td>
                    <td className="num">{formatMoney(op.total, op.currency)}</td>
                    <td>
                      <StatusBadge status={op.status} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
