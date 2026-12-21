import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { LegalLinks } from './LegalPages'

export function WelcomePage() {
  return (
    <div className="welcome">
      <header className="welcome-top welcome-bar">
        <Logo />
        <div className="top-actions">
          <ThemeToggle />
          <Link to="/connexion" className="btn btn-primary">
            Se connecter
          </Link>
        </div>
      </header>
      <div className="welcome-main">
        <section className="welcome-hero stack">
          <p className="eyebrow eyebrow-caps">Votre projet · vos finances · ensemble</p>
          <h1 className="display">Cultivons une vision claire de vos finances.</h1>
          <p className="lead">
            Suivez les apports, les dépenses, les récoltes et les stocks de Yaka Farm, sur ordinateur comme sur téléphone, où
            que vous soyez.
          </p>
          <div className="actions start">
            <Link to="/connexion" className="btn btn-primary btn-lg">
              Accéder à mon espace
            </Link>
            <Link to="/inscription" className="btn btn-secondary btn-lg">
              Créer un compte
            </Link>
          </div>
        </section>
        <div className="landscape" aria-hidden="true">
          <svg viewBox="0 0 416 378" preserveAspectRatio="xMidYMid slice">
            <rect width="416" height="378" fill="var(--art-sky)" />
            <circle cx="305" cy="94" r="40" fill="var(--art-sun)" />
            <path d="M0 216 C140 154 261 147 416 176 V378 H0 Z" fill="var(--art-hill)" />
            <path d="M0 225 C102 177 259 221 416 283 V378 H0 Z" fill="var(--art-field)" />
            <path d="M0 378 C129 291 265 277 416 300 V378 Z" fill="var(--art-ridge)" />
          </svg>
        </div>
      </div>
      <section className="features" aria-label="Points clés">
        <div>
          <strong>Chaque apport compte.</strong>
          <p className="muted small">Un historique clair des contributions.</p>
        </div>
        <div>
          <strong>Chaque activité se suit.</strong>
          <p className="muted small">Les revenus et dépenses au même endroit.</p>
        </div>
        <div>
          <strong>Même sans réseau.</strong>
          <p className="muted small">Consultez les données déjà synchronisées.</p>
        </div>
      </section>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}
