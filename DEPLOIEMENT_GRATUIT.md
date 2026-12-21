# Mise en ligne gratuite (MVP) — Render + Neon

But : l'application tourne en ligne, joignable depuis un téléphone à toute heure, **sans que le PC soit allumé**, et sans rien payer.
La version définitive (serveur loué, nom de domaine, Play Store) reste décrite dans [`DEPLOIEMENT.md`](DEPLOIEMENT.md), à faire une fois que Jordan a donné son accord.

```
Téléphone / PC ──HTTPS──> Render (gratuit) : API FastAPI + interface PWA ──> Neon (gratuit) : PostgreSQL
                          https://yaka-farm.onrender.com                     données + justificatifs
```

| Élément | Offre gratuite | Limite à connaître |
|---|---|---|
| Render (l'application) | 512 Mo de mémoire, HTTPS inclus | **S'endort après 15 min sans visite** ; la 1re ouverture prend alors environ 1 min (voir § 4) |
| Neon (la base) | 0,5 Go | Largement suffisant pour le MVP (photos déjà réduites sur le téléphone) |

Les justificatifs (photos, PDF) sont rangés **dans la base**, car le disque de Render est effacé à chaque redémarrage.

---

## 1. Créer la base sur Neon (5 min)

1. Aller sur **neon.tech** → *Sign up* (le plus simple : « Continue with GitHub »).
2. Créer un projet : nom `yaka-farm`, Postgres **18** (les copies et restaurations ci-dessous utilisent les outils 18 : un `pg_dump` plus ancien refuse un serveur plus récent), région **AWS Europe (Frankfurt)**.
3. Sur la page du projet, bouton **Connect** : copier la *connection string*. Elle ressemble à
   `postgresql://neondb_owner:xxxx@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`
4. **Garder cette adresse secrète** : elle contient le mot de passe de la base. Ne jamais la mettre sur GitHub.

## 2. Mettre l'application en ligne sur Render (10 min)

1. Aller sur **render.com** → *Get Started* → « GitHub ». Autoriser Render à lire le dépôt **Yaka_Farm_Project** (accès à ce seul dépôt).
2. Dans le tableau de bord : **New + → Blueprint**, choisir le dépôt `Yaka_Farm_Project`, branche `main`.
   Render lit le fichier `render.yaml` du dépôt et propose le service `yaka-farm` (offre *Free*).
3. Il demande la valeur de **`YAKA_DATABASE_URL`** : coller l'adresse Neon de l'étape 1, puis **Apply**.
4. Le premier déploiement prend 5 à 10 min. Il est terminé quand le journal affiche `Application startup complete`.
5. L'adresse de l'appli s'affiche en haut de la page du service, par exemple `https://yaka-farm.onrender.com`.
   Vérification : `https://yaka-farm.onrender.com/api/health` doit afficher `{"status":"ok"}`.

Si le nom `yaka-farm` est déjà pris, Render ajoute un suffixe (`yaka-farm-xxxx.onrender.com`). C'est sans importance.

## 3. Créer le compte de Jordan (une seule fois)

**Le plus simple : par la page d'inscription, avec un code administrateur.**

1. Dans Render → service `yaka-farm` → **Environment**, ajouter `YAKA_ADMIN_CODE` = un code long et secret (au moins 12 caractères, par exemple 4 mots au hasard). Enregistrer : Render redémarre.
2. Jordan ouvre `/inscription`, remplit le formulaire, déplie « J'ai un code administrateur » et colle le code. Son compte d'administrateur principal est créé tout de suite. Le développeur principal fait de même : il obtient les mêmes droits.
3. **Une fois les deux comptes créés, supprimer `YAKA_ADMIN_CODE` de Render** : tant qu'il y est, toute personne qui le connaît peut devenir administrateur principal.

Autre possibilité, depuis le PC, directement dans la base Neon :

```bash
cd backend
YAKA_DATABASE_URL="$(cat ~/.yaka-neon)" .venv/bin/python -m app.cli bootstrap --email jordan@... --name "Jordan"
```

Jordan accepte ensuite les demandes d'inscription ou crée les autres membres depuis l'écran **Membres**.

### E-mails « mot de passe oublié » (Brevo, gratuit)

Sans cette étape, le lien « Mot de passe oublié ? » répond normalement mais **n'envoie rien** (un administrateur peut toujours donner un « Nouveau lien » depuis **Membres**).

1. Créer un compte gratuit sur [brevo.com](https://www.brevo.com) (300 e-mails par jour).
2. **Expéditeurs** : ajouter et vérifier l'adresse qui enverra les e-mails (par exemple une adresse Gmail dédiée au projet).
3. **SMTP & API → Clés API** : créer une clé.
4. Dans Render → **Environment** : `YAKA_BREVO_API_KEY` = la clé, `YAKA_MAIL_FROM` = l'adresse vérifiée.
5. Tester : `/mot-de-passe-oublie` avec votre adresse. Le lien est valable 1 heure, une seule fois ; un e-mail au plus toutes les 5 minutes par compte.

Sans nom de domaine à vous, les e-mails peuvent arriver dans les **indésirables** : prévenez les membres.

## 4. Garder l'appli éveillée (recommandé, gratuit)

Sans visite pendant 15 min, Render met l'appli en veille. La page s'affiche quand même tout de suite (elle est gardée sur le téléphone), mais la connexion et les données attendent environ 1 min, le temps que le serveur redémarre.
Pour l'éviter, un service gratuit appelle l'appli toutes les 10 min :

1. Aller sur **cron-job.org** (ou **uptimerobot.com**) et créer un compte gratuit.
2. Nouvelle tâche : URL `https://yaka-farm.onrender.com/api/health`, toutes les **10 minutes**.

L'offre gratuite de Render donne 750 h par mois : assez pour un service allumé en permanence (744 h dans un mois de 31 jours).
Bonus : le service prévient par e-mail si l'appli ne répond plus.

## 5. Installer l'appli sur le téléphone

- **Android (Chrome)** : ouvrir l'adresse Render → menu ⋮ → **Installer l'application** (ou « Ajouter à l'écran d'accueil »).
- **iPhone (Safari)** : bouton Partager → **Sur l'écran d'accueil**.

L'icône Yaka Farm apparaît comme une vraie appli, plein écran, utilisable hors ligne (saisies envoyées au retour du réseau).

## 6. Mettre à jour

Chaque `git push` sur `main` redéploie automatiquement l'appli. Les migrations de la base s'appliquent au démarrage.
Les téléphones reçoivent la nouvelle version au prochain lancement.

## 7. Sauvegardes (automatiques, PC éteint)

Neon ne garde qu'un court historique (quelques heures sur l'offre gratuite). GitHub fait donc une **copie chiffrée chaque lundi** (`.github/workflows/sauvegarde.yml`), gardée 30 jours (soit les 4 dernières). Les justificatifs sont dans la base, donc inclus.

À faire une seule fois, sur GitHub → dépôt → **Settings → Secrets and variables → Actions → New repository secret** :

| Nom | Valeur |
|---|---|
| `NEON_DATABASE_URL` | l'adresse Neon de l'étape 1 |
| `BACKUP_PASSPHRASE` | une longue phrase secrète, **notée en lieu sûr** (sans elle, les copies sont illisibles) |

Puis onglet **Actions → Sauvegarde → Run workflow** pour vérifier que la première copie passe (coche verte).

Restaurer une copie : la télécharger depuis l'onglet Actions (fichier `.zip`), puis depuis le PC :

```bash
unzip sauvegarde-yaka.zip
gpg -d -o yaka.dump yaka_AAAA-MM-JJ.dump.gpg        # demande la phrase secrète
docker run --rm -v "$PWD:/b" postgres:18-alpine pg_restore --clean --if-exists --no-owner -d 'postgresql://…adresse Neon…' /b/yaka.dump
```

Copie manuelle à tout moment, depuis le PC :

```bash
docker run --rm -v "$PWD/backups:/b" postgres:18-alpine pg_dump -Fc -f /b/yaka_$(date +%F).dump 'postgresql://…adresse Neon…'
```

Remarque : GitHub met en pause les tâches planifiées d'un dépôt sans aucun `git push` pendant 60 jours (il prévient par e-mail ; un clic sur « Enable workflow » suffit).

## 8. Passer à la version définitive (plus tard)

Quand Jordan valide le budget, suivre [`DEPLOIEMENT.md`](DEPLOIEMENT.md) (serveur loué + nom de domaine + Play Store).
Pour reprendre les données : faire une copie (§ 7), puis la restaurer sur le serveur avec `deploy/restore.sh`.
