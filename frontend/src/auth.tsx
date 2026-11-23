import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, isNetworkError, type Me } from './api'
import { AuthContext } from './authContext'
import { getKV, pendingCount, rememberIdentity, wipeLocalData, type OfflineIdentity } from './offline/db'
import { startAutoSync } from './offline/sync'

const DAY = 24 * 3600 * 1000

/** Résultat de la vérification d'identité, appliqué ensuite à l'état React. */
type Identity =
  | { kind: 'online'; me: Me }
  | { kind: 'offline'; me: Me; verifiedAt: Date }
  | { kind: 'none'; notice: string }

/** Mémorise l'identité (appareil personnel) ou efface tout (appareil partagé). */
async function persist(me: Me): Promise<void> {
  if (me.personal_device) await rememberIdentity(me)
  else await wipeLocalData()
}

/** Vérifie la session en ligne ; sans réseau, reprend l'identité de l'appareil (7 jours au plus). */
async function resolveIdentity(): Promise<Identity> {
  try {
    const me = await api.me()
    await persist(me)
    return { kind: 'online', me }
  } catch (e) {
    if (!isNetworkError(e)) {
      if (!(e instanceof ApiError) || e.status !== 401) console.error(e)
      return { kind: 'none', notice: '' }
    }
    const cached = await getKV<OfflineIdentity>('identity')
    if (!cached) return { kind: 'none', notice: '' }
    const verifiedAt = new Date(cached.verifiedAt)
    if (Date.now() - verifiedAt.getTime() > cached.me.offline_days * DAY) {
      return {
        kind: 'none',
        notice: 'L’accès hors ligne a expiré. Connectez-vous à Internet pour continuer ; vos saisies en attente sont conservées.',
      }
    }
    return { kind: 'offline', me: cached.me, verifiedAt }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [verifiedAt, setVerifiedAt] = useState<Date | null>(null)
  const [notice, setNotice] = useState('')

  const apply = useCallback((id: Identity) => {
    setMe(id.kind === 'none' ? null : id.me)
    setOffline(id.kind === 'offline')
    setVerifiedAt(id.kind === 'online' ? new Date() : id.kind === 'offline' ? id.verifiedAt : null)
    setNotice(id.kind === 'none' ? id.notice : '')
  }, [])

  const refresh = useCallback(() => resolveIdentity().then(apply), [apply])

  useEffect(() => {
    resolveIdentity()
      .then(apply)
      .finally(() => setLoading(false))
    // Au retour du réseau : revérifier la session et les droits avant d'envoyer quoi que ce soit.
    const onOnline = () => void refresh()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [apply, refresh])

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
      await persist(fresh)
      apply({ kind: 'online', me: fresh })
    },
    [apply],
  )

  const logout = useCallback(
    async (force = false) => {
      if (!force && (await pendingCount()) > 0) return false
      try {
        await api.logout()
      } catch {
        /* hors ligne : la session serveur expirera d'elle-même */
      }
      await wipeLocalData()
      apply({ kind: 'none', notice: '' })
      return true
    },
    [apply],
  )

  return (
    <AuthContext.Provider value={{ me, loading, offline, verifiedAt, notice, login, logout, refresh }}>{children}</AuthContext.Provider>
  )
}
