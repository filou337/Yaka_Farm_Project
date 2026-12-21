import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { can, PROFILE_LABELS } from '../api'
import { useAuth } from '../authContext'
import { formatDate } from '../format'
import { useOnline, useSyncState } from '../offline/hooks'
import { syncNow } from '../offline/sync'
import { Logo } from './Logo'
import { ThemeToggle } from './ThemeToggle'

const DAY = 24 * 3600 * 1000
const REMIND_AFTER_DAYS = 5

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(t)
  }, [intervalMs])
  return now
}

export function Layout() {
  const { me, logout, offline, verifiedAt } = useAuth()
  const online = useOnline()
  const sync = useSyncState()
  const now = useNow(60_000)
  const [confirmLogout, setConfirmLogout] = useState(false)
  if (!me) return null

  async function onLogout() {
    if (!(await logout())) setConfirmLogout(true)
  }

  // Règle des 7 jours : rappel au 5e jour, verrouillage au-delà (les saisies restent sur l'appareil).
  const age = verifiedAt ? now - verifiedAt.getTime() : 0
  const deadline = verifiedAt ? new Date(verifiedAt.getTime() + me.offline_days * DAY) : null
  const expired = offline && age > me.offline_days * DAY
  const remind = me.personal_device && age > REMIND_AFTER_DAYS * DAY && !expired

  const links = [
    { to: '/', label: 'Tableau de bord', short: 'Accueil', icon: '▦', show: true },
    { to: '/operations', label: 'Opérations', icon: '⇅', show: can(me, 'OPERATIONS:READ:SELF') },
    { to: '/stocks', label: 'Stocks', icon: '▤', show: can(me, 'STOCKS:READ:PROJECT') },
    // Pas dans la barre du bas sur téléphone (déjà 6 entrées) : accès depuis le tableau de bord.
    { to: '/campagnes', label: 'Campagnes', icon: '❦', show: can(me, 'REPORTS:READ:PROJECT'), desktopOnly: true },
    {
      to: '/finances',
      label: can(me, 'FINANCE:READ:PROJECT') ? 'Finances' : 'Mon compte',
      short: can(me, 'FINANCE:READ:PROJECT') ? 'Finances' : 'Compte',
      icon: '◈',
      show: can(me, 'FINANCE:READ:SELF'),
    },
    { to: '/membres', label: 'Membres', icon: '◎', show: can(me, 'ACCESS:READ:PROJECT') },
    { to: '/parametres', label: 'Paramètres', icon: '⚙', show: true }, // au moins le partage de l'appli
  ].filter((l) => l.show)

  const waiting = sync.pending + sync.failed

  return (
    <div className="shell">
      <aside className="sidebar">
        <Logo />
        <nav aria-label="Navigation principale">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'} className="navlink">
              <span aria-hidden="true">{l.icon}</span> {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <strong>{me.display_name}</strong>
            <span className="muted">{PROFILE_LABELS[me.profile]}</span>
          </div>
          <ThemeToggle />
          <NavLink to="/mot-de-passe" className="btn btn-ghost">
            Mot de passe
          </NavLink>
          <NavLink to="/confidentialite" className="btn btn-ghost">
            Confidentialité
          </NavLink>
          <button type="button" className="btn btn-ghost" onClick={onLogout}>
            Se déconnecter
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="mobile-only">
            <Logo />
          </span>
          <div className="status-group" role="status" aria-live="polite">
            {waiting > 0 && (
              <button
                type="button"
                className={`badge badge-btn ${sync.failed > 0 ? 'badge-error' : 'badge-info'}`}
                onClick={() => void syncNow()}
                disabled={!online || sync.syncing}
                title={online ? 'Envoyer maintenant' : 'Envoi au retour du réseau'}
              >
                {sync.syncing
                  ? 'Envoi…'
                  : sync.failed > 0
                    ? `${sync.failed} à corriger`
                    : `${sync.pending} en attente`}
              </button>
            )}
            <span className={`badge ${online ? 'badge-ok' : 'badge-warn'}`}>{online ? 'Connecté' : 'Hors ligne'}</span>
          </div>
          <ThemeToggle className="mobile-only" />
          <NavLink to="/mot-de-passe" className="btn btn-ghost mobile-only" aria-label="Mot de passe" title="Mot de passe">
            <span aria-hidden="true">🔑</span>
          </NavLink>
          <button type="button" className="btn btn-ghost mobile-only" onClick={onLogout}>
            Quitter
          </button>
        </header>
        <main className="content">
          {confirmLogout && (
            <div className="card form alert-panel" role="alertdialog" aria-label="Saisies non envoyées">
              <p>
                {waiting > 1 ? (
                  <>
                    <strong>{waiting} saisies non envoyées.</strong> Si vous vous déconnectez maintenant, elles seront définitivement perdues.
                  </>
                ) : (
                  <>
                    <strong>1 saisie non envoyée.</strong> Si vous vous déconnectez maintenant, elle sera définitivement perdue.
                  </>
                )}{' '}
                Reconnectez-vous d’abord à Internet pour synchroniser.
              </p>
              <div className="actions">
                <button type="button" className="btn btn-danger" onClick={() => void logout(true)}>
                  Se déconnecter quand même
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setConfirmLogout(false)}>
                  Rester connecté
                </button>
              </div>
            </div>
          )}
          {sync.sessionExpired && (
            <p className="alert alert-warn" role="alert">
              Votre session a expiré : reconnectez-vous pour envoyer vos saisies. Elles restent sur cet appareil.
            </p>
          )}
          {offline && !expired && (
            <p className="alert alert-info">
              Mode hors ligne : vous consultez les données enregistrées sur cet appareil
              {verifiedAt ? ` (dernière connexion le ${formatDate(verifiedAt.toISOString())})` : ''}. Les nouvelles saisies seront
              envoyées au retour du réseau.
            </p>
          )}
          {remind && deadline && (
            <p className="alert alert-warn" role="status">
              Connectez-vous à Internet avant le {formatDate(deadline.toISOString())} pour garder l’accès hors ligne.
            </p>
          )}
          {expired ? (
            <div className="card empty">
              <h2>Accès hors ligne expiré</h2>
              <p className="muted">
                Sans connexion depuis plus de {me.offline_days} jours, l’accès aux données est verrouillé. Connectez-vous à Internet
                pour continuer. Vos {waiting > 0 ? `${waiting} saisies en attente sont conservées` : 'données ne sont pas effacées'}.
              </p>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      <nav className="bottomnav" aria-label="Navigation principale">
        {links.filter((l) => !('desktopOnly' in l)).map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className="bottomlink">
            <span aria-hidden="true">{l.icon}</span>
            {'short' in l ? l.short : l.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
