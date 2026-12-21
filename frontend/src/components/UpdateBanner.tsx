import { useRegisterSW } from 'virtual:pwa-register/react'

/** Nouvelle version en ligne : on propose de recharger, sans jamais le faire d'office (une saisie en cours serait perdue). */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // L'appli installée peut rester ouverte des jours : on vérifie toutes les heures.
      if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000)
    },
  })
  if (!needRefresh) return null
  return (
    <div className="update-banner" role="status">
      <span>Une nouvelle version de Yaka Farm est disponible.</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => void updateServiceWorker(true)}>
        Mettre à jour
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNeedRefresh(false)}>
        Plus tard
      </button>
    </div>
  )
}
