#!/bin/sh
# Sauvegarde quotidienne de la base (format compressé pg_dump) et des justificatifs (archive tar),
# conservées BACKUP_KEEP_DAYS jours.
# Une sauvegarde est faite au démarrage, puis toutes les 24 h.
set -eu
while true; do
  stamp=$(date -u +%Y-%m-%d_%H%M)
  file="/backups/yaka_${stamp}.dump"
  if pg_dump --format=custom --file="${file}.tmp"; then
    mv "${file}.tmp" "${file}"
    echo "$(date -u) sauvegarde OK : ${file} ($(du -h "${file}" | cut -f1))"
  else
    rm -f "${file}.tmp"
    echo "$(date -u) ÉCHEC de la sauvegarde" >&2
  fi
  # Justificatifs : les fichiers ne sont jamais modifiés, une archive complète par jour suffit.
  arch="/backups/justificatifs_${stamp}.tar.gz"
  if tar -czf "${arch}.tmp" -C /attachments .; then
    mv "${arch}.tmp" "${arch}"
    echo "$(date -u) justificatifs OK : ${arch} ($(du -h "${arch}" | cut -f1))"
  else
    rm -f "${arch}.tmp"
    echo "$(date -u) ÉCHEC de l'archive des justificatifs" >&2
  fi
  find /backups -name 'yaka_*.dump' -mtime +"${BACKUP_KEEP_DAYS}" -delete
  find /backups -name 'justificatifs_*.tar.gz' -mtime +"${BACKUP_KEEP_DAYS}" -delete
  sleep 86400
done
