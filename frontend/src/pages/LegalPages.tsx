import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'

/* Pages publiques exigées par Google Play et le RGPD : accessibles sans connexion.
   Les passages <Todo> sont à compléter avant la publication (voir docs/RGPD_registre.md). */

const UPDATED = '24 novembre 2026'

function Todo({ children }: { children: ReactNode }) {
  return <mark className="todo">[À COMPLÉTER : {children}]</mark>
}

const CONTACT = <Todo>adresse e-mail de contact, ex. contact@yakafarm.fr</Todo>

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="welcome">
      <header className="welcome-top welcome-bar">
        <Link to="/" className="logo-link" aria-label="Accueil Yaka Farm">
          <Logo />
        </Link>
        <div className="top-actions">
          <ThemeToggle />
          <Link to="/" className="btn btn-ghost">
            Accueil
          </Link>
        </div>
      </header>
      <main className="legal">
        <article className="card legal-card">
          <h1>{title}</h1>
          <p className="muted small">Dernière mise à jour : {UPDATED}</p>
          {children}
        </article>
        <LegalLinks />
      </main>
    </div>
  )
}

export function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Informations légales">
      <Link to="/confidentialite">Confidentialité</Link>
      <Link to="/mentions-legales">Mentions légales</Link>
      <Link to="/suppression-compte">Supprimer mon compte</Link>
    </nav>
  )
}

export function PrivacyPage() {
  return (
    <LegalLayout title="Politique de confidentialité">
      <p>
        Yaka Farm est une application privée. Elle sert à suivre le financement, les opérations et les stocks des activités
        agricoles du projet Yaka Farm. Seules les personnes à qui l’administrateur a créé un compte peuvent l’utiliser. Cette page
        explique quelles données sont traitées, pourquoi, pendant combien de temps et quels sont vos droits.
      </p>

      <h2>Responsable du traitement</h2>
      <p>
        Yaka Farm, <Todo>adresse postale</Todo>. Contact :{' '}
        {CONTACT}.
      </p>

      <h2>Données traitées</h2>
      <ul>
        <li>
          <strong>Votre compte :</strong> adresse e-mail, nom affiché, profil (administrateur, comptable, membre…) et droits. Le
          mot de passe n’est jamais conservé en clair : seule une empreinte chiffrée (hachage) est enregistrée.
        </li>
        <li>
          <strong>Les données du projet :</strong> achats, ventes, apports, montants, caisses, stocks, notes saisies. Chaque
          opération indique qui l’a saisie, qui l’a payée ou réalisée et qui l’a validée.
        </li>
        <li>
          <strong>Le journal d’audit :</strong> qui a fait quelle action sensible, et quand. Il sert à vérifier les comptes et à
          détecter les erreurs.
        </li>
        <li>
          <strong>Les données de connexion :</strong> une session (cookie strictement nécessaire, valable 12 heures). L’adresse IP
          est enregistrée lors des tentatives de connexion et d’activation, pour bloquer les tentatives d’intrusion. Elle est
          effacée au bout de 24 heures. Les connexions, déconnexions et échecs (date et heure, sans adresse IP) sont notés
          pour la sécurité : ils ne sont affichés à personne dans l’appli, ni aux autres membres ni à l’administrateur, et ne servent
          pas à suivre votre activité. Le serveur garde aussi un journal technique des requêtes (adresse IP, page demandée) pour
          la sécurité. Sa taille est limitée et les anciennes lignes sont effacées automatiquement.
        </li>
        <li>
          <strong>Sur votre téléphone ou ordinateur :</strong> si vous cochez « Appareil personnel », une copie des données
          utiles est gardée sur l’appareil pour travailler sans réseau, pendant 7 jours au plus sans reconnexion. Sur un appareil
          partagé, rien n’est conservé.
        </li>
      </ul>
      <p>
        L’application n’affiche aucune publicité, n’utilise aucun traceur ni outil de mesure d’audience et ne charge aucune
        ressource externe (polices et images comprises). Les données ne sont jamais vendues.
      </p>

      <h2>Pourquoi et sur quelle base</h2>
      <ul>
        <li>
          Gérer le projet commun et rendre des comptes aux membres qui le financent : intérêt légitime des membres du projet et
          exécution des engagements pris entre eux.
        </li>
        <li>Protéger les comptes et les données (connexion, droits, journal d’audit, sauvegardes) : intérêt légitime.</li>
      </ul>

      <h2>Qui voit vos données</h2>
      <ul>
        <li>Les membres du projet, uniquement selon les droits que l’administrateur leur a donnés.</li>
        <li>
          Les hébergeurs, en tant que sous-traitants techniques : Render Services, Inc. (application) et Neon, LLC, filiale de
          Databricks, Inc. (base de données). Ce sont des sociétés américaines, mais les serveurs et les données sont situés à
          Francfort (Allemagne), dans l’Union européenne. Un accès depuis les États-Unis par ces sociétés reste encadré par le
          Data Privacy Framework UE–États-Unis et par les clauses contractuelles types de la Commission européenne.
        </li>
        <li>
          Brevo (Sendinblue SAS, France), sous-traitant pour l’envoi des e-mails « mot de passe oublié » : il reçoit seulement votre
          adresse e-mail et le lien de réinitialisation.
        </li>
      </ul>
      <p>
        Des membres du projet vivent hors de l’Union européenne (notamment en Afrique) et consultent l’application depuis leur
        pays, selon leurs droits.
      </p>

      <h2>Combien de temps</h2>
      <ul>
        <li>Compte : tant que vous participez au projet. Ensuite, il est désactivé puis supprimé ou anonymisé.</li>
        <li>Demande d’inscription : jusqu’à la décision de l’administrateur, 30 jours au plus. Une demande refusée ou restée sans réponse est effacée.</li>
        <li>
          Opérations financières et journal d’audit : 10 ans, car ils forment
          l’historique des comptes du projet.
        </li>
        <li>Adresses IP des tentatives de connexion : 24 heures. Sessions : 12 heures. Journal des connexions : 12 mois.</li>
        <li>Sauvegardes : les 4 dernières copies hebdomadaires (environ un mois), puis effacement.</li>
      </ul>

      <h2>Sécurité</h2>
      <p>
        Les échanges sont chiffrés (HTTPS). Les mots de passe sont hachés. Les droits sont contrôlés à chaque requête. Le compte
        est verrouillé après plusieurs échecs de connexion. La base de données n’accepte que des connexions chiffrées avec mot de
        passe, et elle est sauvegardée chaque semaine.
      </p>

      <h2>Vos droits</h2>
      <p>
        Vous pouvez accéder à vos données, les faire corriger ou effacer, demander une copie, limiter leur utilisation ou vous y
        opposer. Écrivez à {CONTACT}. Nous répondons sous un mois. Pour supprimer votre compte, voir{' '}
        <Link to="/suppression-compte">Supprimer mon compte</Link>. Si vous estimez que vos droits ne sont pas respectés, vous
        pouvez saisir la CNIL (cnil.fr).
      </p>
    </LegalLayout>
  )
}

export function LegalNoticePage() {
  return (
    <LegalLayout title="Mentions légales">
      <h2>Éditeur</h2>
      <p>
        Yaka Farm, <Todo>adresse postale</Todo>. Contact : {CONTACT}.
      </p>
      <h2>Directeur de la publication</h2>
      <p>
        <Todo>nom du responsable de la publication</Todo>
      </p>
      <h2>Hébergeur</h2>
      <p>
        Application : Render Services, Inc., États-Unis (<Todo>adresse postale et téléphone de Render</Todo>), serveur situé à
        Francfort (Allemagne), render.com.
        <br />
        Base de données : Neon, LLC, filiale de Databricks, Inc., 160 Spear Street, Suite 1300, San Francisco, CA 94105,
        États-Unis, données situées à Francfort (Allemagne), neon.com.
      </p>
      <h2>Polices</h2>
      <p>Satoshi et Boska, de Fontshare (Indian Type Foundry), sous licence ITF Free Font.</p>
      <h2>Données personnelles</h2>
      <p>
        Voir la <Link to="/confidentialite">politique de confidentialité</Link>.
      </p>
    </LegalLayout>
  )
}

export function AccountDeletionPage() {
  return (
    <LegalLayout title="Supprimer mon compte Yaka Farm">
      <p>Vous pouvez demander à tout moment la suppression de votre compte Yaka Farm et des données personnelles associées.</p>

      <h2>Comment faire</h2>
      <ol>
        <li>
          Écrivez à {CONTACT} depuis l’adresse e-mail de votre compte, avec pour objet « Suppression de compte ». Vous pouvez aussi
          le demander directement à l’administrateur du projet.
        </li>
        <li>Votre accès est coupé dès réception de la demande : toutes vos sessions sont fermées.</li>
        <li>La suppression est faite sous un mois au plus, et vous recevez une confirmation.</li>
      </ol>

      <h2>Ce qui est supprimé</h2>
      <ul>
        <li>Votre adresse e-mail, votre mot de passe (empreinte) et vos sessions.</li>
        <li>Vos droits d’accès au projet.</li>
        <li>
          Les données gardées sur vos appareils : l’application ne les affiche plus dès qu’elle constate que l’accès est coupé, et
          au plus tard 7 jours après votre dernière connexion. Elles sont effacées quand vous vous déconnectez.
        </li>
      </ul>

      <h2>Ce qui est conservé</h2>
      <p>
        Les opérations financières déjà validées et le journal d’audit forment l’historique des comptes du projet. Ils sont
        conservés 10 ans. Votre nom y est remplacé par une mention anonyme (« Ancien membre »).
        Les sauvegardes sont effacées au bout d’un mois environ (4 copies hebdomadaires).
      </p>
    </LegalLayout>
  )
}
