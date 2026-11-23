import { can, PROFILE_LABELS } from '../api'
import { useAuth } from '../auth'

export function DashboardPage() {
  const { me } = useAuth()
  if (!me) return null
  const seesAll = can(me, 'FINANCE:READ:PROJECT')

  return (
    <div className="stack">
      <div>
        <p className="eyebrow">{me.project_name}</p>
        <h1>Bonjour {me.display_name}</h1>
        <p className="muted">
          {PROFILE_LABELS[me.profile]} · {seesAll ? 'Vous voyez les finances de tout le projet.' : 'Vous voyez vos propres apports et investissements.'}
        </p>
      </div>

      <div className="kpis">
        {['Apports', 'Ventes', 'Dépenses', 'Trésorerie'].map((label) => (
          <div key={label} className="card kpi">
            <span className="muted small">{label}</span>
            <span className="metric">—</span>
            <span className="muted small">Disponible avec le module finances</span>
          </div>
        ))}
      </div>

      <div className="card empty">
        <h2>Les opérations arrivent bientôt</h2>
        <p className="muted">
          Les achats, ventes, stocks et apports seront ajoutés dans les prochaines étapes. Votre compte et vos droits sont
          déjà en place.
        </p>
      </div>
    </div>
  )
}
