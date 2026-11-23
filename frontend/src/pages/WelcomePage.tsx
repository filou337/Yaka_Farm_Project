import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'

export function WelcomePage() {
  return (
    <div className="welcome">
      <header className="welcome-top">
        <Logo />
      </header>
      <section className="welcome-hero">
        <p className="eyebrow">Espace privé du projet</p>
        <h1 className="display">Suivre ensemble le financement, les récoltes et les stocks.</h1>
        <p className="lead">
          Yaka Farm rassemble les apports, les achats, les ventes et les stocks des activités agricoles, sur ordinateur
          comme sur téléphone, même sans réseau.
        </p>
        <Link to="/connexion" className="btn btn-primary btn-lg">
          Accéder à mon espace
        </Link>
      </section>
      <svg className="welcome-field" viewBox="0 0 1200 220" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 120 C200 60 400 60 600 120 S1000 180 1200 110 V220 H0Z" fill="var(--art-field)" />
        <path d="M0 160 C250 110 450 120 650 160 S1000 200 1200 150 V220 H0Z" fill="var(--art-sage)" />
      </svg>
    </div>
  )
}
