# Revue de sécurité — Yaka Farm V1

**Date :** 23/11/2026

**Objet :** l'ensemble du code (API, interface, hors ligne, imports, déploiement), avant l'ouverture aux membres.

**Méthode :**

- grille OWASP Top 10 et STRIDE, appliquée à chaque point d'entrée ;
- audit des dépendances ;
- recherche de secrets dans l'historique Git ;
- relecture du code ;
- tests ajoutés pour chaque correction (`backend/tests/test_security.py`).

## 1. Ce qui est protégé, et comment

| Menace | Protection en place |
|---|---|
| Vol de mot de passe en base | Hachage Argon2 ; aucun mot de passe ni jeton en clair, ni en base, ni dans les réponses |
| Vol de session (XSS) | Cookie de session `HttpOnly`, `Secure`, `SameSite=Strict` ; jamais de jeton dans `localStorage` ni dans IndexedDB |
| Requêtes forgées (CSRF) | En-tête `X-CSRF-Token` obligatoire pour toute modification, comparé en temps constant |
| Injection de script (XSS) | React échappe tout l'affichage ; aucun HTML injecté à la main ; CSP `default-src 'self'` sans exception |
| Injection SQL | Uniquement des requêtes paramétrées (SQLAlchemy) ; aucune requête construite à la main |
| Accès aux données d'autrui | Refus par défaut ; droits vérifiés **à chaque requête** côté serveur ; filtrage par projet et par auteur ; une opération hors du périmètre répond « introuvable » |
| Élévation de privilèges | Seul l'administrateur principal crée, accepte comme administrateur ou gère les administrateurs ; son compte est protégé ; le comptable ne gère pas les accès |
| Force brute | Verrouillage d'un compte après 5 échecs (15 min) **et** 20 tentatives par adresse IP sur 15 min (limite stockée en base, valable pour tous les processus) |
| Énumération des comptes | Même message et même temps de réponse que l'e-mail existe ou non (hachage factice) |
| Liens d'activation devinés | Jetons aléatoires de 256 bits, stockés hachés, à usage unique, valables 72 h, placés dans le fragment `#` (absents des journaux du serveur) |
| Membre qui quitte le projet | **Désactivation** : sessions coupées immédiatement sur tous les appareils, données conservées |
| Mot de passe oublié | **Nouveau lien d'activation** créé par un administrateur ; l'ancien mot de passe cesse de fonctionner |
| Inscription ouverte (page `/inscription`) | Compte **inactif** tant qu'un administrateur ne l'a pas accepté ; profil Membre imposé (ses seules données) ; même réponse que l'e-mail existe ou non ; 20 demandes par IP sur 15 min et 50 demandes en attente au plus ; demande refusée ou de plus de 30 jours effacée |
| Code administrateur (`YAKA_ADMIN_CODE`) | Toute inscription qui le donne devient administrateur principal (Jordan et le développeur principal) : à retirer de Render juste après ; un compte existant n'est jamais repris ; les administrateurs principaux ne peuvent pas se désactiver entre eux ; 12 caractères minimum sinon désactivé ; comparaison à temps constant ; limité à 20 essais par IP sur 15 min ; tracé dans le journal |
| Changement de mot de passe | Mot de passe actuel exigé (limité par IP, jeton CSRF), autres sessions coupées, journalisé |
| Mot de passe oublié (`/mot-de-passe-oublie`) | Lien à usage unique par e-mail (Brevo), valable 1 h, jeton dans le fragment de l'adresse (jamais dans les journaux) ; même réponse que le compte existe ou non, envoi après la réponse ; rien pour un compte désactivé ou en attente ; un e-mail au plus toutes les 5 min par compte et 20 demandes par IP sur 15 min ; l'ancien mot de passe reste valable jusqu'à l'usage du lien ; toutes les sessions coupées après ; désactiver un compte annule le lien |
| Fichier Excel piégé | Taille limitée (5 Mo envoyés, 60 Mo décompressés) ; analyse XML protégée par `defusedxml` ; 5 000 lignes et 50 colonnes au maximum |
| Montants aberrants | Plafond de 10¹² par montant ; message clair au lieu d'une erreur serveur ; dates futures refusées |
| Fraude ou erreur difficile à retracer | Journal d'audit (qui, quand, avant / après) ; une opération validée est figée ; un mouvement de stock ne se supprime pas |
| Journal des connexions | Connexions, déconnexions, échecs et demandes de mot de passe notés dans le journal d'audit (sans IP) ; lisibles seulement en base, jamais affichés dans l'appli (pas d'indicateur « en ligne ») ; effacés après 12 mois, sessions finies effacées après 1 jour (purge à chaque connexion) |
| Concurrence (double vente du même stock) | Verrous PostgreSQL toujours pris dans le même ordre ; testé avec deux validations simultanées |
| Interception réseau | HTTPS obligatoire (Let's Encrypt), HSTS ; HTTP redirigé vers HTTPS |
| Fuite d'informations | Documentation de l'API masquée en production ; erreurs génériques (500 sans détail) ; en-tête `Server` retiré |
| Intégration dans un autre site (clickjacking) | `X-Frame-Options: DENY`, `frame-ancestors 'none'` |
| Exposition de la base | Aucun port public ; accessible seulement depuis l'API |
| Conteneur compromis | L'API tourne avec un utilisateur non root |
| Données sur un appareil partagé | Rien n'est conservé sans la case « Appareil personnel » ; tout est effacé à la déconnexion |
| Saisies hors ligne envoyées sous un autre compte | Bloqué : une autre personne ne peut pas se connecter tant que des saisies attendent |
| Dépendances vulnérables | `pip-audit` et `npm audit` : 0 vulnérabilité dans ce qui est livré |
| Secrets dans Git | Aucun dans l'historique ; `.env`, `.env.prod`, clés Android et sauvegardes exclus par `.gitignore` |

## 2. Problèmes trouvés et corrigés pendant cette revue

1. **Pas de limite par adresse IP.** Le verrouillage par compte ne suffisait pas : on pouvait essayer un mot de passe sur tous les comptes à la suite. → Limite de 20 tentatives par IP sur 15 min, pour la connexion comme pour l'activation.
2. **Impossible de couper l'accès d'un membre**, ni de traiter un mot de passe oublié. → Désactivation, réactivation et nouveau lien d'activation, dans l'écran Membres.
3. **« Zip bomb » et entités XML dans les fichiers .xlsx.** → Contrôle de la taille décompressée ; `defusedxml` installé (openpyxl l'utilise automatiquement).
4. **Montants démesurés** : une erreur 500 au lieu d'un refus clair. → Plafonds sur les quantités, les prix, les totaux et les soldes d'ouverture.
5. **Dates futures acceptées par l'API** (seul le formulaire les bloquait). → Refusées par le serveur.

## 3. Risques connus et acceptés pour la V1

| Risque | Niveau | Pourquoi c'est accepté / quoi faire |
|---|---|---|
| Données hors ligne non chiffrées sur le téléphone | Moyen | Prévu par l'architecture « si le pilote le confirme ». Limité à l'appareil personnel, 7 jours. À trancher après le pilote. |
| Le verrouillage d'un compte (5 échecs) peut être déclenché volontairement par un tiers | Faible | 15 min seulement, et la limite par IP freine fortement. Un administrateur peut renvoyer un lien si besoin. |
| Le message « compte verrouillé » révèle qu'un compte existe (après 5 échecs) | Faible | Aide les vrais utilisateurs. Application privée de ~20 comptes. |
| Un administrateur peut valider sa propre saisie | Faible | Choix d'organisation : il faut un second valideur. Décision « qui valide, qui le remplace » encore ouverte (checklist §1). |
| Pas de double authentification | Moyen | À ajouter pour Jordan et les valideurs (recommandé par l'architecture). |
| 4 alertes « modérées » dans les outils de construction (`glob`, `minimatch`) | Très faible | Utilisés seulement pendant le build, jamais livrés aux utilisateurs. À revoir à la prochaine mise à jour de `vite-plugin-pwa`. |
| `--forwarded-allow-ips='*'` sur l'API | Très faible | L'API n'est joignable que par Caddy (réseau Docker interne), qui fixe lui-même l'adresse du client. |

## 4. Avant l'ouverture aux membres (hors code)

- [ ] Double authentification sur GitHub, Google (Play Console) et l'hébergeur.
- [ ] Mot de passe de la base généré aléatoirement (`openssl rand -hex 24`) ; `.env.prod` en `chmod 600`.
- [ ] Copie des sauvegardes hors du serveur et **test de restauration réel**.
- [ ] RGPD : politique de confidentialité, registre des traitements, procédure de suppression des données (checklist §4).
- [ ] Refaire cette revue après chaque nouvelle fonction sensible (apports, exports, pièces jointes).
