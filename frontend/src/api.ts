// Client de l'API. La session est un cookie HttpOnly : aucun jeton n'est stocké en JavaScript.

export type Profile = 'PRINCIPAL_ADMIN' | 'ADMIN' | 'ACCOUNTANT' | 'MEMBER'

export interface Me {
  user_id: string
  email: string
  display_name: string
  profile: Profile
  project_id: string
  project_name: string
  permissions: string[]
}

export interface Member {
  user_id: string
  email: string
  display_name: string
  profile: Profile
  active: boolean
}

export interface MemberCreated extends Member {
  activation_token: string
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)yf_csrf=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-CSRF-Token': csrfToken() } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'network', 'Connexion au serveur impossible. Vérifiez votre réseau.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = data?.detail
    const message = typeof detail?.message === 'string' ? detail.message : 'Une erreur est survenue.'
    throw new ApiError(res.status, detail?.code ?? 'error', message)
  }
  return data as T
}

export const api = {
  me: () => request<Me>('GET', '/auth/me'),
  login: (email: string, password: string, personal_device: boolean) =>
    request<Me>('POST', '/auth/login', { email, password, personal_device }),
  logout: () => request<void>('POST', '/auth/logout'),
  activate: (token: string, password: string) => request<void>('POST', '/auth/activate', { token, password }),
  members: () => request<Member[]>('GET', '/members'),
  createMember: (email: string, display_name: string, profile: Profile) =>
    request<MemberCreated>('POST', '/members', { email, display_name, profile }),
}

export const can = (me: Me, permission: string) => me.permissions.includes(permission)

export const PROFILE_LABELS: Record<Profile, string> = {
  PRINCIPAL_ADMIN: 'Administrateur principal',
  ADMIN: 'Administrateur délégué',
  ACCOUNTANT: 'Comptable',
  MEMBER: 'Membre',
}
