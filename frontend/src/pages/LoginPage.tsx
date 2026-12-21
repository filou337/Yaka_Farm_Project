import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../api'
import { useAuth } from '../authContext'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { LegalLinks } from './LegalPages'

export function LoginPage() {
  const { login, notice } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [personal, setPersonal] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(email, password, personal)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth">
      <header className="welcome-top">
        <Logo />
        <div className="top-actions">
          <ThemeToggle />
          <Link to="/" className="btn btn-ghost">
            Retour à l’accueil
          </Link>
        </div>
      </header>
      <div className="auth-grid">
        <div className="auth-intro paper">
          <p className="eyebrow eyebrow-caps">Bienvenue dans votre espace</p>
          <h1 className="display">
            Le projet avance.
            <br />
            Gardons le cap ensemble.
          </h1>
          <p className="muted">Vos informations financières restent accessibles selon les droits de votre compte.</p>
        </div>
        <form className="card form on-paper" onSubmit={submit} noValidate>
          <div>
            <h2>Connexion</h2>
            <p className="muted small">
              Pas encore de compte ? <Link to="/inscription">Créer un compte</Link>
            </p>
          </div>
          <label className="field">
            Adresse e-mail
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            Mot de passe
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
            Appareil personnel (permettra le travail hors ligne)
          </label>
          {notice && !error && (
            <p className="alert alert-warn" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy || !email || !password}>
            {busy ? 'Connexion…' : 'Se connecter'}
          </button>
          <p className="small">
            <Link to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
          </p>
        </form>
      </div>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}
