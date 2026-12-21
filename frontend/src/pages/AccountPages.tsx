import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { LegalLinks } from './LegalPages'

const MIN_LENGTH = 10

function useSubmit() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }
  return { error, setError, busy, run }
}

function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="alert alert-error" role="alert">
      {error}
    </p>
  ) : null
}

export function ForgotPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState('')
  const { error, busy, run } = useSubmit()

  function submit(e: FormEvent) {
    e.preventDefault()
    void run(async () => setSent((await api.forgot(email)).message))
  }

  return (
    <div className="auth">
      <header className="welcome-top">
        <Logo />
        <div className="top-actions">
          <ThemeToggle />
          <Link to="/connexion" className="btn btn-ghost">
            Se connecter
          </Link>
        </div>
      </header>
      <div className="auth-single">
        {sent ? (
          <div className="card form" role="status">
            <h2>Vérifiez vos e-mails</h2>
            <p className="muted">{sent}</p>
            <Link to="/connexion" className="btn btn-primary">
              Retour à la connexion
            </Link>
          </div>
        ) : (
          <form className="card form" onSubmit={submit}>
            <div>
              <h2>Mot de passe oublié</h2>
              <p className="muted small">Indiquez l’adresse de votre compte : vous recevrez un lien pour choisir un nouveau mot de passe.</p>
            </div>
            <label className="field">
              Adresse e-mail
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <ErrorLine error={error} />
            <button type="submit" className="btn btn-primary" disabled={busy || !email}>
              {busy ? 'Envoi…' : 'Recevoir le lien'}
            </button>
            <p className="muted small">Pas de message ? Regardez dans les indésirables, ou demandez un nouveau lien à votre administrateur.</p>
          </form>
        )}
      </div>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}

export function SignupPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', code: '' })
  const [sent, setSent] = useState<{ message: string; admin?: boolean } | null>(null)
  const { error, setError, busy, run } = useSubmit()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (form.password !== form.confirm) return setError('Les deux mots de passe ne correspondent pas.')
    void run(async () => setSent(await api.register(form.email, form.name, form.password, form.code.trim())))
  }

  return (
    <div className="auth">
      <header className="welcome-top">
        <Logo />
        <div className="top-actions">
          <ThemeToggle />
          <Link to="/connexion" className="btn btn-ghost">
            Se connecter
          </Link>
        </div>
      </header>
      <div className="auth-single">
        {sent ? (
          <div className="card form" role="status">
            <h2>{sent.admin ? 'Compte administrateur créé' : 'Demande envoyée'}</h2>
            <p className="muted">{sent.message}</p>
            <Link to="/connexion" className="btn btn-primary">
              Aller à la connexion
            </Link>
          </div>
        ) : (
          <form className="card form" onSubmit={submit}>
            <div>
              <h2>Demander un compte</h2>
              <p className="muted small">
                L’administrateur valide chaque demande. Une fois acceptée, vous voyez vos propres données ; il peut ensuite vous ouvrir d’autres
                espaces.
              </p>
            </div>
            <label className="field">
              Nom affiché
              <input required maxLength={120} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="field">
              Adresse e-mail
              <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label className="field">
              Mot de passe (au moins {MIN_LENGTH} caractères)
              <input
                type="password"
                required
                minLength={MIN_LENGTH}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </label>
            <label className="field">
              Confirmer le mot de passe
              <input type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </label>
            <details>
              <summary className="muted small">J’ai un code administrateur</summary>
              <label className="field">
                Code administrateur
                <input type="password" autoComplete="off" maxLength={200} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
              </label>
            </details>
            <ErrorLine error={error} />
            <button type="submit" className="btn btn-primary" disabled={busy || !form.name || !form.email || form.password.length < MIN_LENGTH}>
              {busy ? 'Envoi…' : 'Envoyer la demande'}
            </button>
            <p className="muted small">
              Vos données sont traitées comme indiqué dans la <Link to="/confidentialite">politique de confidentialité</Link>. Une demande sans
              réponse est effacée au bout de 30 jours.
            </p>
          </form>
        )}
      </div>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}

export function PasswordPage() {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [done, setDone] = useState(false)
  const { error, setError, busy, run } = useSubmit()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (form.next !== form.confirm) return setError('Les deux nouveaux mots de passe ne correspondent pas.')
    void run(async () => {
      await api.changePassword(form.current, form.next)
      setForm({ current: '', next: '', confirm: '' })
      setDone(true)
    })
  }

  return (
    <div className="stack">
      <div>
        <h1>Mot de passe</h1>
        <p className="muted">Changez votre mot de passe. Vos autres appareils seront déconnectés.</p>
      </div>
      {done && (
        <p className="alert alert-ok" role="status">
          Mot de passe changé. Utilisez-le à la prochaine connexion sur vos autres appareils.
        </p>
      )}
      <form className="card form" onSubmit={submit}>
        <label className="field">
          Mot de passe actuel
          <input type="password" required autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        </label>
        <label className="field">
          Nouveau mot de passe (au moins {MIN_LENGTH} caractères)
          <input
            type="password"
            required
            minLength={MIN_LENGTH}
            autoComplete="new-password"
            value={form.next}
            onChange={(e) => setForm({ ...form, next: e.target.value })}
          />
        </label>
        <label className="field">
          Confirmer le nouveau mot de passe
          <input type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </label>
        <ErrorLine error={error} />
        <button type="submit" className="btn btn-primary" disabled={busy || !form.current || form.next.length < MIN_LENGTH}>
          {busy ? 'Enregistrement…' : 'Changer le mot de passe'}
        </button>
      </form>
    </div>
  )
}
