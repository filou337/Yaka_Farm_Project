import { Link } from 'react-router-dom'
import produits from '../assets/apropos-produits.webp'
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
          <a href="#a-propos" className="btn btn-ghost hide-mobile">
            À propos
          </a>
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
      <section id="a-propos" className="welcome-section about" aria-labelledby="apropos">
        <p className="eyebrow eyebrow-caps">À propos de Yaka Farm</p>
        <h2 id="apropos" className="display about-title">Nourrir l’Afrique, notre ambition.</h2>
        <p className="lead">
          Yaka Farm est une association agricole installée à Bimo, sur la route de M’Baïki, en République centrafricaine. Nous
          cultivons, nous transformons sur place et nous vendons des produits locaux, sains et nutritifs, en créant du travail pour
          les jeunes de la région.
        </p>
        <ul className="pillars">
          <li>
            <strong>Production agricole</strong>
            <span className="muted small">Manioc, maïs, arachide, banane plantain et ananas.</span>
          </li>
          <li>
            <strong>Transformation locale</strong>
            <span className="muted small">La valeur reste au village : farines, chips, pâtes et produits séchés.</span>
          </li>
          <li>
            <strong>Développement durable</strong>
            <span className="muted small">Une agriculture qui respecte la terre et la qualité.</span>
          </li>
          <li>
            <strong>Emplois pour les jeunes</strong>
            <span className="muted small">Des métiers au champ, à l’atelier et à la vente.</span>
          </li>
        </ul>

        <div className="chain">
          <figure className="chain-step">
            <img src={recolte} alt="Racines de manioc, épis de maïs et arachides fraîchement récoltés." width={1160} height={380} loading="lazy" />
            <figcaption>
              <span className="chain-num">1</span>
              <strong>Nos matières premières</strong>
              <span className="muted small">Manioc, maïs, arachide, banane plantain, ananas : des cultures locales de qualité.</span>
            </figcaption>
          </figure>
          <figure className="chain-step">
            <img src={produits} alt="Un bol de farine de manioc et un bol de cossettes de manioc." width={870} height={260} loading="lazy" />
            <figcaption>
              <span className="chain-num">2</span>
              <strong>Nos produits transformés</strong>
              <span className="muted small">
                Farine de manioc, cossettes, chikwangue, chips de banane plantain, pâte d’arachide, farine de maïs, feuilles de
                manioc séchées, ananas séché.
              </span>
            </figcaption>
          </figure>
        </div>

        <h3 className="ranges-title">
          <span className="chain-num">3</span> Trois gammes, pour tous les marchés
        </h3>
        <div className="features">
          <div>
            <strong>Économique</strong>
            <p className="muted small">Sachets et pots simples, pour les marchés locaux.</p>
          </div>
          <div>
            <strong>Premium</strong>
            <p className="muted small">Sachets refermables et pots soignés, pour les boutiques et supermarchés.</p>
          </div>
          <div>
            <strong>Professionnelle</strong>
            <p className="muted small">Grands formats (sacs, seaux), pour les restaurants, transformateurs et grossistes.</p>
          </div>
        </div>
      </section>

      <section className="welcome-section" aria-labelledby="partenaires">
        <div className="invest">
          <p className="eyebrow eyebrow-caps">Investir à nos côtés</p>
          <h2 id="partenaires" className="display">Faites pousser le projet avec nous.</h2>
          <p>
            Pour produire plus et mieux, nous cherchons des partenaires : particuliers, entreprises, fondations ou membres de la
            diaspora. Votre soutien peut financer, par exemple :
          </p>
          <ul className="invest-list">
            <li>du matériel de transformation (moulins, séchoirs, presses)</li>
            <li>les emballages de nos trois gammes</li>
            <li>la formation et l’embauche de jeunes de la région</li>
          </ul>
          <div className="actions start">
            <a className="btn btn-invest btn-lg" href="mailto:contact@yakafarm.com?subject=Partenariat%20Yaka%20Farm">
              Devenir partenaire
            </a>
            <a className="btn btn-invest-ghost btn-lg" href="tel:+33684931178">
              Nous appeler
            </a>
          </div>
          <p className="small invest-note">
            Chaque partenariat est discuté directement avec l’association. Rien sur ce site ne constitue une offre
            d’investissement ni une promesse de rendement.
          </p>
        </div>
      </section>

      <section className="welcome-section" aria-labelledby="contact">
        <p className="eyebrow eyebrow-caps">Nous contacter</p>
        <h2 id="contact">Yaka Farm</h2>
        <address className="features contact">
          <div>
            <strong>Exploitation</strong>
            <span className="muted small">Bimo, route de M’Baïki, République centrafricaine</span>
          </div>
          <div>
            <strong>Téléphone</strong>
            <a href="tel:+23672716439">+236 727 16 439 (Centrafrique)</a>
            <a href="tel:+33684931178">+33 6 84 93 11 78 (France)</a>
          </div>
          <div>
            <strong>En ligne</strong>
            <a href="mailto:contact@yakafarm.com">contact@yakafarm.com</a>
            <a href="https://www.tiktok.com/@yakafarm0" target="_blank" rel="noopener noreferrer">
              TikTok @yakafarm0
            </a>
          </div>
        </address>
      </section>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}
