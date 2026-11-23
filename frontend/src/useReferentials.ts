import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type Activity, type Location, type Participant, type Product, type ProjectInfo, type TreasuryAccount } from './api'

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
      setData({ project, accounts, activities, products, participants, locations })
      setError('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Erreur de chargement.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { ...data, error, loading, reload }
}
