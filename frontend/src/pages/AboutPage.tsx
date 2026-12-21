import { Link } from 'react-router-dom'
import champ from '../assets/accueil-champ.webp'
import produits from '../assets/apropos-produits.webp'
import recolte from '../assets/apropos-recolte.webp'
import { useAuth } from '../authContext'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { LegalLinks } from './LegalPages'

/** Page publique de présentation de l'association (connecté ou non). */
export function AboutPage() {
  const { me } = useAuth()
  return (
    <div className="welcome">
      <header className="welcome-top welcome-bar">
        <Logo />
        <div className="top-actions">
          <ThemeToggle />
          <Link to={me ? '/' : '/connexion'} className="btn btn-primary">
            {me ? 'Mon espace' : 'Se connecter'}
          </Link>
        </div>
      </header>
      <main className="about-page">
      <section className="welcome-section about" aria-labelledby="apropos">
        <p className="eyebrow eyebrow-caps">À propos de Yaka Farm</p>
        <h1 id="apropos" className="display about-title">Nourrir l’Afrique, notre ambition.</h1>
        <p className="lead">
          Yaka Farm est une association agricole installée à Bimo, sur la route de M’Baïki, en République centrafricaine. Nous
          cultivons, nous transformons sur place et nous vendons des produits locaux, sains et nutritifs, en créant du travail pour
          les jeunes de la région.
        </p>
        <img className="about-banner" src={recolte} alt="Racines de manioc, épis de maïs et arachides fraîchement récoltés." width={1160} height={380} />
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
            <img src={champ} alt="Des mains plantent une jeune pousse de manioc dans la terre d’un champ." width={1240} height={700} loading="lazy" />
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
      </main>
      <footer className="site-foot">
        <LegalLinks />
      </footer>
    </div>
  )
}
