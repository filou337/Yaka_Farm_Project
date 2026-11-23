import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, isNetworkError, type Me } from './api'
import { getKV, pendingCount, rememberIdentity, wipeLocalData, type OfflineIdentity } from './offline/db'
import { startAutoSync } from './offline/sync'

interface AuthState {
  me: Me | null
  loading: boolean
  /** Identité reprise de l'appareil, faute de réseau (pas de vérification serveur en cours). */
  offline: boolean
  /** Dernière vérification en ligne, pour la règle des 7 jours. */
  verifiedAt: Date | null
  /** Message affiché sur l'écran de connexion (ex. accès hors ligne expiré). */
  notice: string
  login: (email: string, password: string, personalDevice: boolean) => Promise<void>
  /** Renvoie false si des saisies non envoyées empêchent la déconnexion sans confirmation. */
  logout: (force?: boolean) => Promise<boolean>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)
const DAY = 24 * 3600 * 1000

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [verifiedAt, setVerifiedAt] = useState<Date | null>(null)
  const [notice, setNotice] = useState('')

  const adoptOnline = useCallback(async (fresh: Me) => {
    if (fresh.personal_device) await rememberIdentity(fresh)
    else await wipeLocalData() // appareil partagé : aucune donnée conservée
    setMe(fresh)
    setOffline(false)
    setVerifiedAt(new Date())
    setNotice('')
  }, [])

  const refresh = useCallback(async () => {
    try {
      await adoptOnline(await api.me())
    } catch (e) {
      if (isNetworkError(e)) {
        const cached = await getKV<OfflineIdentity>('identity')
        if (!cached) return setMe(null)
        const at = new Date(cached.verifiedAt)
        if (Date.now() - at.getTime() > cached.me.offline_days * DAY) {
          setMe(null)
          setNotice('L’accès hors ligne a expiré. Connectez-vous à Internet pour continuer ; vos saisies en attente sont conservées.')
          return
        }
        setMe(cached.me)
        setOffline(true)
        setVerifiedAt(at)
      } else {
        if (!(e instanceof ApiError) || e.status !== 401) console.error(e)
        setMe(null)
      }
    }
  }, [adoptOnline])

  useEffect(() => {
    void refresh().finally(() => setLoading(false))
    // Au retour du réseau : revérifier la session et les droits avant d'envoyer quoi que ce soit.
    const onOnline = () => void refresh()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [refresh])

  // Synchronisation automatique seulement pour un utilisateur sur appareil personnel.
  useEffect(() => {
    if (me?.personal_device) return startAutoSync()
  }, [me?.personal_device, me?.user_id])

  const login = useCallback(
    async (email: string, password: string, personalDevice: boolean) => {
      const fresh = await api.login(email, password, personalDevice)
      // Des saisies non envoyées restent sur l'appareil : ne jamais les effacer ni les envoyer sous un autre compte.
      const cached = await getKV<OfflineIdentity>('identity')
      if ((await pendingCount()) > 0 && cached && (cached.me.user_id !== fresh.user_id || !personalDevice)) {
        await api.logout().catch(() => {})
        throw new ApiError(
          409,
          'pending_other_session',
          cached.me.user_id !== fresh.user_id
            ? `Des saisies de ${cached.me.display_name} n’ont pas encore été envoyées. Reconnectez-vous avec ce compte pour les synchroniser.`
            : 'Des saisies non envoyées sont sur cet appareil : cochez « Appareil personnel » pour les synchroniser.',
        )
      }
      await adoptOnline(fresh)
    },
    [adoptOnline],
  )

  const logout = useCallback(async (force = false) => {
    if (!force && (await pendingCount()) > 0) return false
    try {
      await api.logout()
    } catch {
      /* hors ligne : la session serveur expirera d'elle-même */
    }
    await wipeLocalData()
    setMe(null)
    setOffline(false)
    return true
  }, [])

  return (
    <AuthContext.Provider value={{ me, loading, offline, verifiedAt, notice, login, logout, refresh }}>{children}</AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return ctx
}
