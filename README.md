# Yaka Farm

Application privée de gestion agricole pour suivre le **financement**, les **opérations** et les **stocks** des activités du projet Yaka Farm, sur ordinateur et téléphone, avec saisie hors ligne.

> **Statut :** V1 en ligne pour les premiers pilotes : **https://yaka-farm.onrender.com**. Voir `YAYA FARM APP CHECK LIST.txt`.

## Accès en ligne

| Page | Adresse |
|---|---|
| Accueil | https://yaka-farm.onrender.com |
| Connexion | https://yaka-farm.onrender.com/connexion |
| Demander un compte | https://yaka-farm.onrender.com/inscription |
| Changer son mot de passe (connecté) | https://yaka-farm.onrender.com/mot-de-passe |
| Mot de passe oublié | https://yaka-farm.onrender.com/mot-de-passe-oublie |
| Confidentialité | https://yaka-farm.onrender.com/confidentialite |
| État du serveur | https://yaka-farm.onrender.com/api/health |

- **Hébergement gratuit :** Render (Francfort) pour l'appli, Neon PostgreSQL 18 (Francfort, SSL obligatoire) pour la base.
  Déploiement automatique à chaque push sur `main`, migrations appliquées au démarrage.
- **Réveil :** sur l'offre gratuite, le serveur s'endort après 15 min sans visite ; la première ouverture peut prendre ~1 min.
- **Comptes :** chacun demande son compte sur `/inscription` ; un administrateur principal l'accepte depuis l'écran **Membres**
  (profil Membre par défaut : ses seules données) et peut ensuite ouvrir d'autres droits.
- **Administrateurs principaux** (Jordan et le développeur principal) : inscription avec le code `YAKA_ADMIN_CODE`
  défini dans Render, à retirer de Render une fois les deux comptes créés. Détails dans [`DEPLOIEMENT_GRATUIT.md`](DEPLOIEMENT_GRATUIT.md).
- **Installer sur le téléphone :** ouvrir l'adresse dans Chrome (Android) ou Safari (iPhone), puis « Ajouter à l'écran d'accueil ».

## Contenu du dépôt

| Fichier | Description |
|---|---|
| [`Yaka_Farm_Cahier_des_charges.pdf`](Yaka_Farm_Cahier_des_charges.pdf) | Besoins, fonctionnalités, règles de gestion et critères de recette (v1.1) |
| [`Yaka_Farm_Faisabilite.pdf`](Yaka_Farm_Faisabilite.pdf) | Étude de faisabilité préliminaire, comparaison des solutions et risques (v1.1) |
| [`Yaka_Farm_Architecture_detaillee.pdf`](Yaka_Farm_Architecture_detaillee.pdf) | Architecture technique proposée : composants, données, synchronisation, sécurité (v1.0) |
| [`Yaka_Farm_Maquette.html`](Yaka_Farm_Maquette.html) | Maquette interactive des écrans (à ouvrir dans un navigateur) |

## Périmètre de la V1

- Comptes privés créés par l'administrateur ou demandés en ligne puis acceptés par lui, droits configurables (lecture, saisie, validation, export, partage)
- Espace **Comptes et finances** pour le comptable
- Achats et ventes **au comptant**
- Investissements et apports personnels
- Suivi des stocks (entrées, sorties, pertes, ajustements)
- Tableaux de bord et indicateurs par activité
- Conversion **EUR ⇄ FCFA** (XOF ou XAF selon le pays)
- Import initial Excel (`.xlsx`) ou CSV, exports autorisés
- Historique et **saisie hors ligne**

**Hors périmètre :** crédit, paiements partiels, échéanciers, prêts, paiements intégrés, connexion bancaire, comptabilité réglementaire.

## Architecture proposée

| Couche | Choix |
|---|---|
| Interface | PWA responsive — React + TypeScript, Vite, service worker |
| Données locales | IndexedDB (données autorisées, brouillons, file d'envoi) |
| Serveur | API Python **FastAPI** (monolithe modulaire) |
| Base de données | **PostgreSQL** (source de vérité) |
| Fichiers | Stockage objet privé, accès contrôlé par l'API |
| Traitements longs | Processus de travaux différés avec file SQL |

La base centrale fait foi : le cache local permet de consulter et de saisir hors ligne, mais la validation définitive et les droits restent contrôlés par le serveur.

## Voir la maquette

Ouvrir `Yaka_Farm_Maquette.html` dans un navigateur. Aucune installation n'est nécessaire.

## Points encore ouverts

- Règles des apports et participations
- Droits des utilisateurs et du comptable sur les stocks
- Pays (choix XOF / XAF), hébergement et protection des données
- Budget et date de livraison

## Contexte

Environ 20 utilisateurs, en France et en Afrique. Porteur du projet : Philippe Roumbo.

## Développement

Structure du code :

```
backend/    API FastAPI + SQLAlchemy + Alembic (Python 3.13)
frontend/   PWA React + TypeScript + Vite
docker-compose.yml   PostgreSQL 17 local (port 5434) ; la base en ligne (Neon) est en PostgreSQL 18
```

> **Mise en ligne gratuite (MVP) :** voir [`DEPLOIEMENT_GRATUIT.md`](DEPLOIEMENT_GRATUIT.md) (Render + Neon, sans PC allumé).
> **Mise en ligne définitive :** voir [`DEPLOIEMENT.md`](DEPLOIEMENT.md) (serveur, HTTPS, sauvegardes, application Android).
> **Sécurité :** voir [`SECURITE.md`](SECURITE.md) (revue OWASP, protections, risques acceptés).

### Premier lancement

```bash
# 1. Base de données
docker compose up -d

# 2. Backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/alembic upgrade head
.venv/bin/python -m app.cli bootstrap --email jordan@exemple.fr --name "Jordan"   # crée le projet + l'admin principal
.venv/bin/uvicorn app.main:app --reload --port 8000

# 3. Frontend (autre terminal)
cd frontend
npm install
npm run dev      # http://localhost:5173
```

### Tests

```bash
cd backend && .venv/bin/python -m pytest
cd frontend && npm run build
```

Tests de bout en bout du mode hors ligne (Chrome requis) :

```bash
cd backend && YAKA_DATABASE_URL=postgresql+psycopg://yaka:yaka_dev@localhost:5434/yaka_test .venv/bin/python scripts/seed_e2e.py
YAKA_DATABASE_URL=postgresql+psycopg://yaka:yaka_dev@localhost:5434/yaka_test YAKA_COOKIE_SECURE=false .venv/bin/uvicorn app.main:app --port 8000
cd frontend && npm run build && npx vite preview --port 4173      # autre terminal
node e2e/offline-sync.mjs /tmp && node e2e/offline-edge-cases.mjs /tmp && node e2e/offline-stocks.mjs /tmp && node e2e/offline-attachments.mjs /tmp   # base e2e à réinitialiser entre chaque
```

### Ce qui fonctionne déjà

- Création des comptes par un administrateur, puis activation par lien (valable 72 h, à usage unique)
- Demande de compte en ligne (`/inscription`), acceptée ou refusée par l'administrateur ; profil Membre par défaut (ses seules données) ;
  demande sans réponse effacée au bout de 30 jours
- Code administrateur (`YAKA_ADMIN_CODE`) : l'inscription avec ce code crée un administrateur principal
- Changement de mot de passe par chaque membre (autres appareils déconnectés)
- Mot de passe oublié : lien par e-mail (Brevo), valable 1 h, à usage unique
- Partage de l'appli par QR code (Paramètres), vers la page « Créer un compte »
- Connexion par session sécurisée (cookie HttpOnly, protection CSRF, verrouillage après 5 échecs)
- Droits par profil : refus par défaut, refus explicite prioritaire, contrôle à chaque requête
- Journal d'audit des actions sensibles
- Interface installable (PWA) : accueil, connexion, activation, tableau de bord, membres
- Achats et ventes au comptant : brouillon → soumise → validée ou refusée (avec motif) ; une opération validée est figée
- Montants calculés par le serveur en décimal exact, arrondis à la devise (centimes en EUR, unités en FCFA)
- Caisses et comptes en EUR ou FCFA (XOF/XAF choisi par l'administrateur principal), solde mis à jour à la validation
- Activités agricoles et produits ; conversion indicative EUR ⇄ FCFA (1 EUR = 655,957 FCFA)
- Protection contre les doublons (identifiant fourni par l'appareil) et contre les modifications concurrentes (version)
- Stocks par produit et lieu, valorisés au coût moyen pondéré (CUMP) en EUR : récoltes, pertes, inventaires,
  sorties automatiques à la validation d'une vente, entrées à la validation d'un achat ; jamais de stock négatif,
  y compris en cas de validations simultanées ; seuils d'alerte de stock bas
- Tableau de bord : ventes, achats, solde des opérations, trésorerie à date, valeur des stocks, graphique mensuel,
  détail par activité et par caisse, filtres période / activité / devise, alertes (à valider, stock bas)
- Hors ligne (appareil personnel) : l'appli s'ouvre sans réseau, les ventes et achats saisis partent
  automatiquement au retour du réseau, sans doublon ; une saisie refusée reste sur l'appareil pour correction ;
  stocks consultables hors ligne (copie de la dernière connexion), récoltes, pertes et inventaires saisis hors ligne
  puis envoyés dans l'ordre de saisie (le serveur refuse toujours un stock négatif) ; justificatifs (photos, PDF)
  joints hors ligne à la saisie ou sur la fiche d'une opération, envoyés après leur opération, sans doublon ;
  accès hors ligne limité à 7 jours ; un appareil partagé ne garde aucune donnée
- Import Excel (.xlsx) / CSV : stock de départ et historique d'achats et ventes ; correspondance des colonnes
  proposée automatiquement, valeurs fixes pour tout le fichier, aperçu ligne par ligne (prête, à corriger, doublon)
  avec les mêmes contrôles que la saisie, confirmation tout-ou-rien, validation du lot ; modèles Excel téléchargeables
- Espace Comptes et finances : journal de chaque caisse avec solde courant, transferts internes entre caisses
  (neutres dans les flux, parité fixe EUR/FCFA, validation puis annulation par écritures inverses), comptes des membres
  (ce que chacun a payé et réalisé) ; chaque membre voit son propre compte
- Thèmes Jour et Nuit, pages légales publiques (confidentialité, mentions légales, suppression de compte)
- Exports Excel et CSV (opérations, journaux de caisse, transferts, comptes des membres, stocks), soumis au droit
  d'export et inscrits au journal d'audit ; anonymisation d'un compte sur demande (RGPD)
- Écran « Droits » : l'administrateur principal règle, pour chaque personne, chaque module et action
  (aucun, les siennes, tout le projet, interdit), avec effet immédiat et trace dans le journal d'audit
- Campagnes agricoles (une période de production d'une activité) : achats, ventes et récoltes rattachés à une campagne,
  résultat par activité et par campagne (provisoire tant qu'elle est ouverte), coût de production par unité récoltée ;
  clôture refusée s'il reste des opérations en attente, campagne clôturée protégée, réouverture avec motif journalisé
- Justificatifs (photo du reçu ou PDF) sur chaque opération : photo réduite sur le téléphone avant l'envoi,
  métadonnées (dont la position GPS) supprimées, fichiers privés servis seulement après contrôle des droits, sauvegardés chaque jour
