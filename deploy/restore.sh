#!/bin/sh
# Restaure une sauvegarde dans la base de production (ÉCRASE les données actuelles).
# Usage (sur le serveur, dans le dossier du projet) : sh deploy/restore.sh backups/yaka_AAAA-MM-JJ_HHMM.dump
set -eu
dump="${1:?Indiquez le fichier .dump à restaurer}"
[ -f "$dump" ] || { echo "Fichier introuvable : $dump" >&2; exit 1; }
printf "Restaurer %s et ÉCRASER la base actuelle ? Tapez OUI : " "$dump"
read -r answer
[ "$answer" = "OUI" ] || { echo "Annulé."; exit 1; }
compose="docker compose -f docker-compose.prod.yml --env-file .env.prod"
$compose stop api
$compose exec -T db pg_restore --clean --if-exists --no-owner -U yaka -d yaka < "$dump"
$compose start api
echo "Restauration terminée."
