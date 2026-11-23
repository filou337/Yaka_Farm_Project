import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, can, type ImportBatch, type ImportKind, type ImportRowStatus } from '../api'
import { useAuth } from '../authContext'
import { useReferentials } from '../useReferentials'

const KIND_LABELS: Record<ImportKind, string> = { STOCK_OPENING: 'Stock de départ', OPERATIONS: 'Historique des achats et ventes' }
const KIND_HELP: Record<ImportKind, string> = {
  STOCK_OPENING: 'Une ligne par produit et lieu : produit, lieu, quantité, et si possible la valeur. À importer en premier.',
  OPERATIONS:
    'Une ligne par opération : date, type (vente ou achat), caisse, produit ou libellé, quantité, prix ou montant. Les opérations arrivent « à valider ».',
}
const ROW_LABELS: Record<ImportRowStatus, string> = {
  PENDING: 'À contrôler',
  READY: 'Prête',
  ERROR: 'À corriger',
  DUPLICATE: 'Doublon',
  IMPORTED: 'Importée',
}
const ROW_TONE: Record<ImportRowStatus, string> = {
  PENDING: 'badge-neutral',
  READY: 'badge-ok',
  ERROR: 'badge-error',
  DUPLICATE: 'badge-warn',
  IMPORTED: 'badge-info',
}

export function ImportPage() {
  const { me } = useAuth()
  const refs = useReferentials()
  const [kind, setKind] = useState<ImportKind>('STOCK_OPENING')
  const [file, setFile] = useState<File | null>(null)
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [defaults, setDefaults] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState<ImportRowStatus | ''>('')
  const [history, setHistory] = useState<ImportBatch[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const loadHistory = () => api.imports().then(setHistory).catch(() => {})
  useEffect(() => {
    void loadHistory()
  }, [])

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      return await fn()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }

  function adopt(b: ImportBatch) {
    setBatch(b)
    setMapping(b.mapping)
    setDefaults(b.defaults)
    setFilter('')
  }

  async function onUpload(e: FormEvent) {
    e.preventDefault()
    if (!file) return
    const b = await run(() => api.uploadImport(kind, file))
    if (b) {
      adopt(b)
      void loadHistory()
    }
  }

  async function onPreview() {
    if (!batch) return
    const b = await run(() => api.previewImport(batch.id, mapping, defaults))
    if (b) {
      adopt(b)
      if (b.counts.ERROR) setFilter('ERROR')
    }
  }

  async function onConfirm() {
    if (!batch) return
    const r = await run(() => api.confirmImport(batch.id))
    if (r) {
      adopt(await api.importBatch(batch.id))
      setNotice(`${r.imported} ligne${r.imported > 1 ? 's' : ''} importée${r.imported > 1 ? 's' : ''}${r.skipped ? `, ${r.skipped} laissée${r.skipped > 1 ? 's' : ''} de côté` : ''}.`)
      void loadHistory()
    }
  }

  async function onValidate() {
    if (!batch) return
    const r = await run(() => api.validateImport(batch.id))
    if (r) {
      setNotice(
        `${r.validated} opération${r.validated > 1 ? 's' : ''} validée${r.validated > 1 ? 's' : ''}.` +
          (r.failed.length ? ` ${r.failed.length} non validée(s) : ` + r.failed.map((f) => `ligne ${f.line_no} — ${f.message}`).join(' ; ') : ''),
      )
    }
  }

  async function onCancel() {
    if (!batch) return
    await run(() => api.cancelImport(batch.id))
    setBatch(null)
    setFile(null)
    void loadHistory()
  }

  // Valeurs proposées pour les valeurs fixes.
  const options: Record<string, string[]> = useMemo(
    () => ({
      type: ['Vente', 'Achat'],
      account: refs.accounts.map((a) => a.name),
      location: refs.locations.map((l) => l.name),
      activity: refs.activities.map((a) => a.name),
      currency: refs.project?.currencies ?? ['EUR'],
    }),
    [refs.accounts, refs.locations, refs.activities, refs.project],
  )

  if (!me) return null
  const canValidate = can(me, 'OPERATIONS:VALIDATE:PROJECT')
  const rows = batch?.rows?.filter((r) => !filter || r.status === filter) ?? []
  const shownCols = batch ? batch.fields.map((f) => mapping[f.key]).filter((c, i, a) => c && a.indexOf(c) === i) : []
  const previewed = batch?.rows?.some((r) => r.status !== 'PENDING')
  const ready = batch?.counts.READY ?? 0

  return (
    <div className="stack">
      <div>
        <Link to="/parametres" className="btn btn-ghost back">
          ← Paramètres
        </Link>
        <h1>Importer des données</h1>
        <p className="muted">
          Fichier Excel (.xlsx) ou CSV, 5 000 lignes au maximum. Rien n’est enregistré avant votre confirmation, et chaque ligne passe les
          mêmes contrôles qu’une saisie.
        </p>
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

      {!batch && (
        <form className="card form" onSubmit={onUpload}>
          <h2>1. Choisir le fichier</h2>
          <div className="segmented" role="radiogroup" aria-label="Type d’import">
            {(['STOCK_OPENING', 'OPERATIONS'] as ImportKind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <p className="muted small">
            {KIND_HELP[kind]}{' '}
            <a href={`/api/imports/template?kind=${kind}`} download>
              Télécharger un modèle Excel
            </a>
          </p>
          <p className="muted small">
            Les caisses, activités, produits et lieux cités dans le fichier doivent déjà exister dans{' '}
            <Link to="/parametres">Paramètres</Link> (les majuscules et accents ne comptent pas).
          </p>
          <label className="field">
            Fichier
            <input type="file" accept=".xlsx,.csv" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !file}>
              {busy ? 'Lecture…' : 'Lire le fichier'}
            </button>
          </div>
        </form>
      )}

      {batch && batch.status === 'DRAFT' && (
        <section className="card form">
          <div className="page-head">
            <div>
              <h2>2. Associer les colonnes</h2>
              <p className="muted small">
                {batch.filename} · {batch.row_count} ligne{batch.row_count > 1 ? 's' : ''} · {KIND_LABELS[batch.kind]}
              </p>
            </div>
            <button type="button" className="btn btn-ghost danger-text" onClick={onCancel} disabled={busy}>
              Annuler l’import
            </button>
          </div>
          <div className="mapping">
            {batch.fields.map((f) => (
              <div key={f.key} className="mapping-row">
                <span className="mapping-label">
                  {f.label}
                  {f.required && <span className="req" aria-label="obligatoire"> *</span>}
                </span>
                <label className={`field${f.allow_default ? '' : ' span-2'}`}>
                  <span className="sr-only">Colonne pour {f.label}</span>
                  <select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                    <option value="">— Aucune colonne —</option>
                    {batch.headers.map((h) => (
                      <option key={h}>{h}</option>
                    ))}
                  </select>
                </label>
                {f.allow_default ? (
                  <label className="field">
                    <span className="sr-only">Valeur fixe pour {f.label}</span>
                    {options[f.key] ? (
                      <select value={defaults[f.key] ?? ''} onChange={(e) => setDefaults({ ...defaults, [f.key]: e.target.value })}>
                        <option value="">{mapping[f.key] ? 'Si vide : —' : 'Valeur fixe : —'}</option>
                        {options[f.key].map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        placeholder={f.key.endsWith('date') ? 'Valeur fixe : JJ/MM/AAAA' : 'Valeur fixe'}
                        value={defaults[f.key] ?? ''}
                        onChange={(e) => setDefaults({ ...defaults, [f.key]: e.target.value })}
                      />
                    )}
                  </label>
                ) : null}
              </div>
            ))}
          </div>
          <p className="muted small">* obligatoire : une colonne, ou une valeur fixe pour tout le fichier.</p>
          <div className="actions">
            <button type="button" className={`btn ${previewed ? 'btn-secondary' : 'btn-primary'}`} onClick={onPreview} disabled={busy}>
              {busy ? 'Contrôle…' : previewed ? 'Contrôler à nouveau' : 'Contrôler les lignes'}
            </button>
          </div>
        </section>
      )}

      {batch && previewed && (
        <section className="card form">
          <h2>{batch.status === 'DRAFT' ? '3. Vérifier puis importer' : 'Résultat'}</h2>
          <div className="segmented" role="tablist" aria-label="Filtrer les lignes">
            <button type="button" role="tab" aria-selected={filter === ''} className={filter === '' ? 'active' : ''} onClick={() => setFilter('')}>
              Toutes ({batch.row_count})
            </button>
            {(['READY', 'IMPORTED', 'ERROR', 'DUPLICATE'] as ImportRowStatus[])
              .filter((s) => batch.counts[s])
              .map((s) => (
                <button key={s} type="button" role="tab" aria-selected={filter === s} className={filter === s ? 'active' : ''} onClick={() => setFilter(s)}>
                  {ROW_LABELS[s]} ({batch.counts[s]})
                </button>
              ))}
          </div>
          <div className="table-wrap import-table">
            <table>
              <thead>
                <tr>
                  <th className="num">Ligne</th>
                  <th>État</th>
                  <th>Motif</th>
                  {shownCols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 500).map((r) => (
                  <tr key={r.line_no}>
                    <td className="num">{r.line_no}</td>
                    <td>
                      <span className={`badge ${ROW_TONE[r.status]}`}>{ROW_LABELS[r.status]}</span>
                    </td>
                    <td className="wrap">{r.errors?.join(' ; ')}</td>
                    {shownCols.map((c) => (
                      <td key={c}>{r.raw[c]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 500 && <p className="muted small table-title">500 premières lignes affichées.</p>}
          </div>
          {batch.status === 'DRAFT' && (
            <div className="actions">
              {(batch.counts.ERROR ?? 0) > 0 && (
                <span className="muted small">Les lignes à corriger seront laissées de côté : corrigez le fichier et réimportez-les plus tard.</span>
              )}
              <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy || ready === 0}>
                {busy ? 'Import…' : `Importer ${ready} ligne${ready > 1 ? 's' : ''}`}
              </button>
            </div>
          )}
          {batch.status === 'CONFIRMED' && (
            <div className="actions">
              <button type="button" className="btn btn-secondary" onClick={() => { setBatch(null); setFile(null) }}>
                Nouvel import
              </button>
              {batch.kind === 'OPERATIONS' && canValidate && (
                <button type="button" className="btn btn-primary" onClick={onValidate} disabled={busy}>
                  {busy ? 'Validation…' : 'Valider les opérations importées'}
                </button>
              )}
              {batch.kind === 'OPERATIONS' && (
                <Link to="/operations?status=SUBMITTED" className="btn btn-ghost">
                  Voir les opérations à valider
                </Link>
              )}
            </div>
          )}
        </section>
      )}

      {history.length > 0 && (
        <section className="card table-wrap">
          <h2 className="table-title">Imports précédents</h2>
          <table className="table-click">
            <thead>
              <tr>
                <th>Fichier</th>
                <th className="hide-sm">Type</th>
                <th>État</th>
                <th className="num">Lignes</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} tabIndex={0} onClick={() => void run(() => api.importBatch(h.id)).then((b) => b && adopt(b))}>
                  <td className="ellipsis">{h.filename}</td>
                  <td className="hide-sm">{KIND_LABELS[h.kind]}</td>
                  <td>{{ DRAFT: 'Brouillon', CONFIRMED: 'Importé', CANCELLED: 'Annulé' }[h.status]}</td>
                  <td className="num">
                    {h.counts.IMPORTED ? `${h.counts.IMPORTED} / ` : ''}
                    {h.row_count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
