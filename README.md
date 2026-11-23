# Yaka Farm

Application privée de gestion agricole pour suivre le **financement**, les **opérations** et les **stocks** des activités du projet Yaka Farm, sur ordinateur et téléphone, avec saisie hors ligne.

> **Statut :** phase de cadrage. Le dépôt contient les documents de conception et une maquette d'interface. Le développement n'a pas encore commencé.

## Contenu du dépôt

| Fichier | Description |
|---|---|
| [`Yaka_Farm_Cahier_des_charges.pdf`](Yaka_Farm_Cahier_des_charges.pdf) | Besoins, fonctionnalités, règles de gestion et critères de recette (v1.1) |
| [`Yaka_Farm_Faisabilite.pdf`](Yaka_Farm_Faisabilite.pdf) | Étude de faisabilité préliminaire, comparaison des solutions et risques (v1.1) |
| [`Yaka_Farm_Architecture_detaillee.pdf`](Yaka_Farm_Architecture_detaillee.pdf) | Architecture technique proposée : composants, données, synchronisation, sécurité (v1.0) |
| [`Yaka_Farm_Maquette.html`](Yaka_Farm_Maquette.html) | Maquette interactive des écrans (à ouvrir dans un navigateur) |

## Périmètre de la V1

- Comptes privés créés par l'administrateur, droits configurables (lecture, saisie, validation, export, partage)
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
