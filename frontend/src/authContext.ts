import { createContext, useContext } from 'react'
import type { Me } from './api'

export interface AuthState {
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

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return ctx
}
