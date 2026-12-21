import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api'
import { Logo } from '../components/Logo'

const MIN_LENGTH = 10

export function ActivatePage() {
  // Le jeton est dans le fragment (#token=…) : il n'est jamais envoyé dans les journaux du serveur web.
  // Lu une fois : le fragment est effacé de l'adresse après l'envoi.
  const [{ token, reset }] = useState(() => {
    const params = new URLSearchParams(window.location.hash.slice(1))
    return { token: params.get('token') ?? '', reset: params.get('reset') === '1' } // reset : lien « mot de passe oublié »
  })
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== confirm) return setError('Les deux mots de passe ne correspondent pas.')
    setError('')
    setBusy(true)
    try {
      await api.activate(token, password)
      setDone(true)
      history.replaceState(null, '', '/activation')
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
      </header>
      <div className="auth-single">
        {done ? (
          <div className="card form">
            <h2>{reset ? 'Mot de passe changé' : 'Compte activé'}</h2>
            <p className="muted">Vous pouvez maintenant vous connecter avec votre adresse e-mail et ce mot de passe.</p>
            <Link to="/connexion" className="btn btn-primary">
              Se connecter
            </Link>
          </div>
        ) : !token ? (
          <div className="card form">
            <h2>Lien incomplet</h2>
            <p className="muted">Ouvrez le lien complet reçu par e-mail ou transmis par votre administrateur.</p>
          </div>
        ) : (
          <form className="card form" onSubmit={submit}>
            <div>
              <h2>{reset ? 'Nouveau mot de passe' : 'Activer mon compte'}</h2>
              <p className="muted small">Choisissez un mot de passe d’au moins {MIN_LENGTH} caractères.</p>
            </div>
            <label className="field">
              Nouveau mot de passe
              <input type="password" autoComplete="new-password" minLength={MIN_LENGTH} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="field">
              Confirmer
              <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            {error && (
              <p className="alert alert-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || password.length < MIN_LENGTH}>
              {busy ? 'Enregistrement…' : reset ? 'Enregistrer' : 'Activer'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
