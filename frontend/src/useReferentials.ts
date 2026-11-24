import { useCallback, useEffect, useState } from 'react'
import { getKV, setKV } from './offline/db'
import { api, ApiError, isNetworkError, type Activity, type Campaign, type Location, type Participant, type Product, type ProjectInfo, type TreasuryAccount } from './api'

export interface Referentials {
  project: ProjectInfo | null
  accounts: TreasuryAccount[]
  activities: Activity[]
  campaigns: Campaign[]
  products: Product[]
  participants: Participant[]
  locations: Location[]
}

const EMPTY: Referentials = { project: null, accounts: [], activities: [], campaigns: [], products: [], participants: [], locations: [] }

type Loaded = { data: Referentials; fromCache: boolean } | { error: string }

/** Charge les listes de référence ; sans réseau, reprend la copie de l'appareil. */
async function loadReferentials(): Promise<Loaded> {
  try {
    const [project, accounts, activities, campaigns, products, participants, locations] = await Promise.all([
      api.project(),
      api.accounts(),
      api.activities(),
      api.campaigns(),
      api.products(),
      api.participants(),
      api.locations(),
    ])
    const fresh = { project, accounts, activities, campaigns, products, participants, locations }
    // Copie locale pour le hors ligne, seulement sur un appareil personnel (identité mémorisée).
    if (await getKV('identity')) await setKV('referentials', fresh)
    return { data: fresh, fromCache: false }
  } catch (e) {
    const cached = isNetworkError(e) ? await getKV<Referentials>('referentials') : undefined
    // Copie faite avant l'arrivée des campagnes : champ absent.
    if (cached) return { data: { ...EMPTY, ...cached }, fromCache: true }
    return { error: e instanceof ApiError ? e.message : 'Erreur de chargement.' }
  }
}

/** Listes de référence (comptes, activités, campagnes, produits, personnes, lieux). */
export function useReferentials() {
  const [data, setData] = useState<Referentials>(EMPTY)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [fromCache, setFromCache] = useState(false)

  const apply = useCallback((r: Loaded) => {
    if ('error' in r) setError(r.error)
    else {
      setData(r.data)
      setFromCache(r.fromCache)
      setError('')
    }
    setLoading(false)
  }, [])

  const reload = useCallback(() => loadReferentials().then(apply), [apply])

  useEffect(() => {
    loadReferentials().then(apply)
  }, [apply])

  return { ...data, error, loading, fromCache, reload }
}
