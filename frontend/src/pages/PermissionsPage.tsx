import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, PROFILE_LABELS, type Grant, type PermAction, type PermModule, type Permissions } from '../api'

/* Écran des droits : Jordan choisit, module par module, ce que chaque personne peut faire.
   Le serveur applique la règle « refus par défaut, refus explicite prioritaire » à chaque requête. */

type Choice = '' | 'SELF' | 'PROJECT' | 'DENY'

interface Cell {
  action: PermAction
  label: string
  self?: string // libellé de « les siennes » si ce niveau existe
  project?: string // libellé de « tout le projet » (absent si seul « les siennes » a un sens)
  adminOnly?: boolean
}

const MATRIX: { module: PermModule; title: string; help: string; cells: Cell[] }[] = [
  {
    module: 'OPERATIONS', title: 'Achats et ventes', help: 'Saisie et validation des opérations au comptant.',
    cells: [
      { action: 'READ', label: 'Consulter', self: 'Celles qu’il a saisies', project: 'Toutes' },
      { action: 'WRITE', label: 'Saisir et modifier les brouillons', self: 'Les siennes', project: 'Toutes' },
      { action: 'VALIDATE', label: 'Valider ou refuser', project: 'Toutes' },
    ],
  },
  {
    module: 'FINANCE', title: 'Comptes et finances', help: 'Caisses, transferts entre caisses et comptes des membres.',
    cells: [
      { action: 'READ', label: 'Consulter', self: 'Son propre compte', project: 'Tout le projet' },
      { action: 'WRITE', label: 'Créer des caisses et proposer des transferts', project: 'Oui' },
      { action: 'VALIDATE', label: 'Valider, refuser ou annuler un transfert', project: 'Oui' },
      { action: 'EXPORT', label: 'Exporter son propre compte', self: 'Oui' },
    ],
  },
  {
    module: 'STOCKS', title: 'Stocks', help: 'Fermé par défaut au comptable et aux membres (décision en attente).',
    cells: [
      { action: 'READ', label: 'Consulter', project: 'Oui' },
      { action: 'WRITE', label: 'Récoltes, pertes, inventaires, lieux', project: 'Oui' },
    ],
  },
  {
    module: 'REPORTS', title: 'Tableau de bord et exports', help: 'L’export demande aussi le droit de consulter les données exportées.',
    cells: [
      { action: 'READ', label: 'Voir le tableau de bord', project: 'Oui' },
      { action: 'EXPORT', label: 'Exporter (Excel, CSV)', project: 'Oui' },
    ],
  },
  {
    module: 'IMPORTS', title: 'Imports Excel', help: 'Reprise de l’historique et du stock de départ.',
    cells: [{ action: 'WRITE', label: 'Importer des fichiers', project: 'Oui' }],
  },
  {
    module: 'ACCESS', title: 'Comptes et droits', help: 'Seul un administrateur délégué peut gérer des comptes. Les droits restent réservés à Jordan.',
    cells: [
      { action: 'READ', label: 'Voir la liste des membres', project: 'Oui' },
      { action: 'WRITE', label: 'Créer, désactiver, envoyer un lien', project: 'Oui', adminOnly: true },
    ],
  },
]

const key = (m: PermModule, a: PermAction) => `${m}:${a}`

function toChoices(grants: Grant[]): Record<string, Choice> {
  const out: Record<string, Choice> = {}
  for (const g of grants) {
    const k = key(g.module, g.action)
    if (g.effect === 'DENY') out[k] = 'DENY'
    else if (out[k] !== 'DENY' && out[k] !== 'PROJECT') out[k] = g.scope
  }
  return out
}

export function PermissionsPage() {
  const { id = '' } = useParams()
  const [perm, setPerm] = useState<Permissions | null>(null)
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.permissions(id).then(
      (p) => {
        setPerm(p)
        setChoices(toChoices(p.grants))
      },
      (e) => setError(e instanceof ApiError ? e.message : 'Erreur de chargement.'),
    )
  }, [id])

  const known = useMemo(() => new Set(MATRIX.flatMap((m) => m.cells.map((c) => key(m.module, c.action)))), [])
  const norm = (c: Record<string, Choice>) => JSON.stringify(Object.entries(c).filter(([, v]) => v).sort())
  const dirty = perm ? norm(toChoices(perm.grants)) !== norm(choices) : false

  async function save() {
    if (!perm) return
    setError('')
    setNotice('')
    setBusy(true)
    const grants: Grant[] = [
      // Droits hors de cet écran (ex. partage) : conservés tels quels.
      ...perm.grants.filter((g) => !known.has(key(g.module, g.action))),
      ...Object.entries(choices)
        .filter(([, v]) => v)
        .map(([k, v]) => {
          const [module, action] = k.split(':') as [PermModule, PermAction]
          return v === 'DENY'
            ? { module, action, scope: 'PROJECT' as const, effect: 'DENY' as const }
            : { module, action, scope: v as 'SELF' | 'PROJECT', effect: 'ALLOW' as const }
        }),
    ]
    try {
      const p = await api.setPermissions(perm.user_id, perm.acl_version, grants)
      setPerm(p)
      setChoices(toChoices(p.grants))
      setNotice('Droits enregistrés. Ils s’appliquent immédiatement, sans reconnexion.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div>
        <Link to="/membres" className="btn btn-ghost back">
          ← Membres
        </Link>
        <h1>Droits de {perm?.display_name ?? '…'}</h1>
        {perm && (
          <p className="muted">
            Profil : {PROFILE_LABELS[perm.profile]}. Sans réglage, l’accès est refusé. « Interdit » l’emporte toujours, même sur un autre droit.
          </p>
        )}
      </div>
      {perm?.editable && (
        <button type="button" className="btn btn-ghost btn-sm perm-reset" disabled={busy} onClick={() => setChoices(toChoices(perm.defaults))}>
          ↺ Revenir aux droits par défaut du profil
        </button>
      )}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {notice && <p className="alert alert-ok-inline" role="status">{notice}</p>}
      {perm && !perm.editable && (
        <p className="alert alert-info">
          {perm.profile === 'PRINCIPAL_ADMIN' ? 'L’administrateur principal a tous les droits.' : 'Seul l’administrateur principal peut modifier ces droits.'}
        </p>
      )}

      {perm && (
        <div className="perm-grid">
          {MATRIX.map((m) => (
            <section key={m.module} className="card perm-card" aria-labelledby={`perm-${m.module}`}>
              <h2 id={`perm-${m.module}`}>{m.title}</h2>
              <p className="muted small">{m.help}</p>
              {m.cells.map((c) => {
                const k = key(m.module, c.action)
                const locked = !perm.editable || (c.adminOnly && perm.profile !== 'ADMIN')
                return (
                  <label key={k} className="field perm-row">
                    <span>{c.label}</span>
                    <select
                      value={choices[k] ?? ''}
                      disabled={locked}
                      onChange={(e) => setChoices({ ...choices, [k]: e.target.value as Choice })}
                      className={choices[k] === 'DENY' ? 'perm-deny' : choices[k] ? 'perm-on' : ''}
                    >
                      <option value="">Non</option>
                      {c.self && <option value="SELF">{c.self}</option>}
                      {c.project && <option value="PROJECT">{c.project}</option>}
                      <option value="DENY">Interdit</option>
                    </select>
                  </label>
                )
              })}
            </section>
          ))}
        </div>
      )}

      {perm?.editable && dirty && (
        <div className="perm-bar sticky-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            Enregistrer
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setChoices(toChoices(perm.grants))}>
            Annuler
          </button>
        </div>
      )}
    </div>
  )
}
