import { useCallback, useEffect, useState } from 'react'
import { getKV, setKV } from './offline/db'
import { api, ApiError, isNetworkError, type Activity, type Location, type Participant, type Product, type ProjectInfo, type TreasuryAccount } from './api'

export interface Referentials {
  project: ProjectInfo | null
  accounts: TreasuryAccount[]
  activities: Activity[]
  products: Product[]
  participants: Participant[]
  locations: Location[]
}

const EMPTY: Referentials = { project: null, accounts: [], activities: [], products: [], participants: [], locations: [] }

/** Charge les listes de référence (comptes, activités, produits, personnes). */
export function useReferentials() {
  const [data, setData] = useState<Referentials>(EMPTY)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [fromCache, setFromCache] = useState(false)

  const reload = useCallback(async () => {
    try {
      const [project, accounts, activities, products, participants, locations] = await Promise.all([
        api.project(),
        api.accounts(),
        api.activities(),
        api.products(),
        api.participants(),
        api.locations(),
      ])
      const fresh = { project, accounts, activities, products, participants, locations }
      setData(fresh)
      setFromCache(false)
      setError('')
      // Copie locale pour le hors ligne, seulement sur un appareil personnel (identité mémorisée).
      if (await getKV('identity')) await setKV('referentials', fresh)
    } catch (e) {
      const cached = isNetworkError(e) ? await getKV<Referentials>('referentials') : undefined
      if (cached) {
        setData(cached)
        setFromCache(true)
        setError('')
      } else setError(e instanceof ApiError ? e.message : 'Erreur de chargement.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { ...data, error, loading, fromCache, reload }
}
