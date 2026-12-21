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

      <section className="welcome-section" aria-labelledby="propose">
        <p className="eyebrow eyebrow-caps">Ce que propose l’appli</p>
        <h2 id="propose">Tout le projet au même endroit, pour chacun selon son rôle.</h2>
        <div className="features">
          <div>
            <strong>Achats et ventes</strong>
            <p className="muted small">Chaque opération au comptant est saisie, vérifiée puis validée. Une opération validée ne se modifie plus.</p>
          </div>
          <div>
            <strong>Stocks et récoltes</strong>
            <p className="muted small">Entrées, sorties, pertes et inventaires par produit et par lieu, avec une alerte quand un stock devient bas.</p>
          </div>
          <div>
            <strong>Campagnes agricoles</strong>
            <p className="muted small">Le résultat et le coût de production de chaque campagne, activité par activité.</p>
          </div>
          <div>
            <strong>Caisses et comptes</strong>
            <p className="muted small">Le solde de chaque caisse en euros ou en francs CFA, et ce que chaque membre a payé ou réalisé.</p>
          </div>
          <div>
            <strong>Justificatifs</strong>
            <p className="muted small">La photo d’un reçu ou un PDF joint à chaque opération, gardés en privé.</p>
          </div>
          <div>
            <strong>Même sans réseau</strong>
            <p className="muted small">Sur votre téléphone, saisissez au champ : tout part automatiquement au retour du réseau.</p>
          </div>
        </div>
      </section>

      <section className="welcome-section" aria-labelledby="comment">
        <p className="eyebrow eyebrow-caps">Comment ça marche</p>
        <h2 id="comment">Trois étapes pour rejoindre le projet.</h2>
        <ol className="features steps">
          <li>
            <strong>1. Demandez un compte</strong>
            <p className="muted small">Avec votre nom, votre adresse e-mail et un mot de passe, sur la page « Créer un compte ».</p>
          </li>
          <li>
            <strong>2. L’administrateur l’accepte</strong>
            <p className="muted small">Chaque demande est validée à la main. Une demande sans réponse est effacée au bout de 30 jours.</p>
          </li>
          <li>
            <strong>3. Vous voyez ce qui vous concerne</strong>
            <p className="muted small">Par défaut, vos propres données. L’administrateur peut vous ouvrir d’autres espaces selon votre rôle.</p>
          </li>
        </ol>
        <div className="actions start">
          <Link to="/inscription" className="btn btn-primary">
            Créer un compte
          </Link>
          <Link to="/connexion" className="btn btn-ghost">
            J’ai déjà un compte
          </Link>
        </div>
      </section>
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
