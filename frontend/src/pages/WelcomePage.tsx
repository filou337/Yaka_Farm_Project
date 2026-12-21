import { Link } from 'react-router-dom'
import recolte from '../assets/apropos-recolte.webp'
import champ from '../assets/accueil-champ.webp'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { LegalLinks } from './LegalPages'

export function WelcomePage() {
  return (
    <div className="welcome">
      <header className="welcome-top welcome-bar">
        <Logo />
        <div className="top-actions">
          <Link to="/a-propos" className="btn btn-ghost hide-mobile">
            À propos
          </Link>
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
        <div className="landscape">
          <img src={champ} alt="Des mains plantent une jeune pousse de manioc dans la terre d’un champ." width={1240} height={700} />
        </div>
      </div>

      <section className="welcome-section" aria-labelledby="qui">
        <Link to="/a-propos" className="about-teaser">
          <img src={recolte} alt="" width={1160} height={380} loading="lazy" />
          <span className="about-teaser-text">
            <span className="eyebrow eyebrow-caps">Qui sommes-nous ?</span>
            <strong id="qui">Yaka Farm, une association agricole en Centrafrique</strong>
            <span className="muted small">Nos cultures, nos produits, et comment soutenir le projet.</span>
            <span className="about-teaser-cta">Découvrir l’association →</span>
          </span>
        </Link>
      </section>

      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}
