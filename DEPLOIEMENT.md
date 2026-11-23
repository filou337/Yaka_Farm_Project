# Mise en ligne de Yaka Farm

Ce guide couvre :

- le serveur (application web en HTTPS) ;
- les sauvegardes ;
- l'emballage Android pour le Play Store.

Les commandes `sh` se lancent **sur le serveur**, sauf mention contraire.

```
Internet ──HTTPS──> Caddy (web)  ──/api──> API FastAPI ──> PostgreSQL
                     │ certificats Let's Encrypt         (aucun port public)
                     └ interface PWA + assetlinks.json   + sauvegarde quotidienne
```

---

## 1. Ce qu'il faut acheter ou décider

| Élément | Recommandation | Coût indicatif |
|---|---|---|
| Serveur | VPS dans l'Union européenne (RGPD) : 2 vCPU, 4 Go de RAM, 40 Go de disque, Debian 12 | 5 à 10 € / mois |
| Nom de domaine | ex. `yakafarm.fr` ; l'appli sur `app.yakafarm.fr` | ≈ 10 € / an |
| Copie des sauvegardes hors du serveur | stockage objet européen (compatible S3) | < 1 € / mois |
| Compte Google Play Console | voir la checklist, section 2 | 25 $ une fois |

> Le nom `app.yakafarm.fr` est un exemple utilisé dans les fichiers de configuration (`.env.prod.example`, `android/twa-manifest.json`) : remplacez-le partout par le vrai domaine.

---

## 2. Préparer le serveur (une seule fois)

1. **DNS :** chez le registraire du domaine, créer un enregistrement `A` de `app` vers l'adresse IP du serveur (et `AAAA` pour l'IPv6 si disponible).
2. **Sécurité de base** (Debian 12, connecté en root la première fois) :

```sh
adduser yaka && usermod -aG sudo yaka            # utilisateur personnel, pas root
# Copier votre clé SSH publique dans /home/yaka/.ssh/authorized_keys, puis :
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh
apt update && apt install -y ufw unattended-upgrades git
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw enable
dpkg-reconfigure -plow unattended-upgrades       # mises à jour de sécurité automatiques
```

3. **Docker :** suivre la procédure officielle « Install Docker Engine on Debian » (docs.docker.com), puis `sudo usermod -aG docker yaka`.

---

## 3. Installer l'application

```sh
# Le dépôt est privé : créer une « deploy key » en lecture seule (GitHub > Settings > Deploy keys)
git clone git@github.com:filou337/Yaka_Farm_Project.git yakafarm && cd yakafarm/Yaka_Farm_Project

cp .env.prod.example .env.prod
nano .env.prod                                   # DOMAIN, ACME_EMAIL, POSTGRES_PASSWORD (openssl rand -hex 24)
chmod 600 .env.prod

docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps    # tout doit être « healthy » / « running »

# Créer le projet et le compte de Jordan (mot de passe demandé de façon masquée)
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api python -m app.cli bootstrap --email jordan@... --name "Jordan"
```

Ouvrir `https://app.yakafarm.fr` : le cadenas HTTPS doit apparaître (certificat obtenu automatiquement en quelques secondes).

**Vérifications rapides :**

```sh
curl -sI https://app.yakafarm.fr | grep -iE "strict-transport|content-security"   # en-têtes de sécurité présents
curl -s https://app.yakafarm.fr/api/health                                         # {"status":"ok"}
curl -s -o /dev/null -w "%{http_code}\n" https://app.yakafarm.fr/api/docs           # 404 : documentation non publiée
```

### Mettre à jour l'application

```sh
cd ~/yakafarm/Yaka_Farm_Project && git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build      # migrations appliquées au démarrage
```

Les téléphones reçoivent la nouvelle version de l'interface automatiquement au prochain lancement. Il n'est **pas** nécessaire de republier sur le Play Store, sauf si l'emballage Android change (§ 5).

---

## 4. Sauvegardes

- Le service `backup` fait un `pg_dump` **au démarrage puis toutes les 24 h** dans `./backups`, et garde 14 jours.
- **Une sauvegarde qui reste sur le même serveur ne protège pas d'une panne du serveur.** Copier chaque nuit `./backups` vers un stockage externe, par exemple avec `rclone` et une tâche `cron` :

  ```sh
  0 4 * * * rclone copy ~/yakafarm/Yaka_Farm_Project/backups distant:yakafarm-backups
  ```

- **Tester une restauration** une fois par mois (sur un serveur de test de préférence) :

```sh
sh deploy/restore.sh backups/yaka_2026-12-01_0300.dump     # demande de taper OUI
```

- Le volume `caddy_data` contient les certificats ; le fichier `.env.prod` contient le mot de passe de la base. Gardez-en une copie hors ligne.

---

## 5. Application Android (Play Store)

L'application Android est une **Trusted Web Activity** : elle ouvre `https://app.yakafarm.fr` en plein écran, avec le même code que le site. Il faut que le site soit en ligne (§ 3) avant de commencer.

**À faire sur votre ordinateur**, avec Node.js. Bubblewrap installe lui-même Java et les outils Android au premier lancement.

```sh
npm install -g @bubblewrap/cli
cd android
# Remplacer app.yakafarm.fr par le vrai domaine dans twa-manifest.json, puis :
bubblewrap init --manifest https://app.yakafarm.fr/manifest.webmanifest   # proposer de garder twa-manifest.json
bubblewrap build                                                          # produit app-release-bundle.aab
```

### La clé de signature

- `bubblewrap init` crée `yakafarm-upload.keystore` et demande deux mots de passe.
- **Sauvegardez le fichier ET les mots de passe** hors de l'ordinateur : clé USB, gestionnaire de mots de passe…
- Ne les mettez **jamais** sur GitHub. Le `.gitignore` les exclut.
- Si vous les perdez, mettre à jour l'app devient très compliqué.

### Dans la Play Console

1. Créer l'application et activer **Play App Signing**.
2. Envoyer `app-release-bundle.aab` dans une version **Test fermé**.
3. Dans **Configuration > Intégrité de l'application**, copier l'empreinte **SHA-256 du certificat de signature de l'application**.
4. La coller dans `deploy/well-known/assetlinks.json` à la place de `A_REMPLACER_…`. Le nom du paquet doit rester `fr.yakafarm.app`.
5. Remettre le site à jour (§ 3, « Mettre à jour »).
6. Vérifier que `https://app.yakafarm.fr/.well-known/assetlinks.json` affiche bien l'empreinte.

Sans cette empreinte, l'app s'ouvre avec une barre d'adresse comme un navigateur.

### Les nouvelles versions de l'app Android

Augmenter `appVersionCode` dans `twa-manifest.json`, puis lancer `bubblewrap update && bubblewrap build`.

La suite (fiche Play Store, déclarations, testeurs) suit les sections 6 et 7 de la checklist.

---

## 6. Ce qui reste à surveiller

- **Le disque** du serveur : `df -h`.
- **Les journaux :** `docker compose -f docker-compose.prod.yml --env-file .env.prod logs --since 1h`.
- **La disponibilité :** une alerte gratuite est possible (ex. un service de surveillance qui appelle `https://app.yakafarm.fr/api/health` toutes les 5 minutes).
- **Les polices Satoshi et Boska** sont chargées depuis Fontshare. Hors ligne, l'appli utilise une police de secours. Pour les intégrer au site, voir la licence Fontshare.
