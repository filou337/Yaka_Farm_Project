import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { can, PROFILE_LABELS } from '../api'
import { useAuth } from '../auth'
import { Logo } from './Logo'

function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

export function Layout() {
  const { me, logout } = useAuth()
  const online = useOnline()
  if (!me) return null

  const links = [
    { to: '/', label: 'Tableau de bord', short: 'Accueil', icon: '▦', show: true },
    { to: '/operations', label: 'Opérations', icon: '⇅', show: can(me, 'OPERATIONS:READ:SELF') },
    { to: '/stocks', label: 'Stocks', icon: '▤', show: can(me, 'STOCKS:READ:PROJECT') },
    { to: '/membres', label: 'Membres', icon: '◎', show: can(me, 'ACCESS:READ:PROJECT') },
    { to: '/parametres', label: 'Paramètres', icon: '⚙', show: can(me, 'OPERATIONS:READ:SELF') },
  ].filter((l) => l.show)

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
          <button type="button" className="btn btn-ghost" onClick={logout}>
            Se déconnecter
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="mobile-only">
            <Logo />
          </span>
          <span className={`badge ${online ? 'badge-ok' : 'badge-warn'}`} role="status">
            {online ? 'Connecté' : 'Hors ligne'}
          </span>
          <button type="button" className="btn btn-ghost mobile-only" onClick={logout}>
            Quitter
          </button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="bottomnav" aria-label="Navigation principale">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className="bottomlink">
            <span aria-hidden="true">{l.icon}</span>
            {'short' in l ? l.short : l.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
