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
    const message =
      typeof detail?.message === 'string'
        ? detail.message
        : Array.isArray(detail)
          ? 'Certains champs sont invalides. Vérifiez la saisie.'
          : 'Une erreur est survenue.'
    throw new ApiError(res.status, detail?.code ?? 'error', message)
  }
  return data as T
}

export type Currency = 'EUR' | 'XOF' | 'XAF'
export type OperationType = 'PURCHASE' | 'SALE'
export type OperationStatus = 'DRAFT' | 'SUBMITTED' | 'VALIDATED' | 'REJECTED'

export interface ProjectInfo {
  id: string
  name: string
  cfa_currency: Currency | null
  currencies: Currency[]
}
export interface Activity { id: string; name: string; active: boolean }
export interface Product { id: string; name: string; unit: string; active: boolean }
export interface Participant { id: string; display_name: string }
export interface TreasuryAccount {
  id: string
  name: string
  currency: Currency
  opening_balance: string
  opening_date: string
  balance: string | null
  active: boolean
}

// Montants et quantités : chaînes décimales ("1250.5"), jamais de nombres flottants envoyés au serveur.
export interface LineInput { product_id: string | null; label: string; quantity: string; unit_price: string }
export interface Line extends LineInput { id: string; amount: string }

export interface OperationInput {
  type: OperationType
  op_date: string
  paid_on: string | null
  account_id: string
  activity_id: string | null
  category: string | null
  counterparty: string | null
  note: string | null
  executor_id: string | null
  funder_id: string | null
  lines: LineInput[]
}

export interface Operation extends Omit<OperationInput, 'lines' | 'paid_on'> {
  id: string
  status: OperationStatus
  version: number
  paid_on: string
  currency: Currency
  total: string
  author_id: string
  submitted_at: string | null
  decided_by: string | null
  decided_at: string | null
  rejection_reason: string | null
  created_at: string
  lines: Line[]
}

export interface OperationFilters { type?: OperationType; status?: OperationStatus; activity_id?: string; from?: string; to?: string }

export const api = {
  me: () => request<Me>('GET', '/auth/me'),
  login: (email: string, password: string, personal_device: boolean) =>
    request<Me>('POST', '/auth/login', { email, password, personal_device }),
  logout: () => request<void>('POST', '/auth/logout'),
  activate: (token: string, password: string) => request<void>('POST', '/auth/activate', { token, password }),
  members: () => request<Member[]>('GET', '/members'),
  createMember: (email: string, display_name: string, profile: Profile) =>
    request<MemberCreated>('POST', '/members', { email, display_name, profile }),

  project: () => request<ProjectInfo>('GET', '/project'),
  setCfaCurrency: (cfa_currency: Currency) => request<ProjectInfo>('PATCH', '/project', { cfa_currency }),
  participants: () => request<Participant[]>('GET', '/participants'),
  activities: () => request<Activity[]>('GET', '/activities'),
  createActivity: (name: string) => request<Activity>('POST', '/activities', { name }),
  products: () => request<Product[]>('GET', '/products'),
  createProduct: (name: string, unit: string) => request<Product>('POST', '/products', { name, unit }),
  accounts: () => request<TreasuryAccount[]>('GET', '/treasury-accounts'),
  createAccount: (body: { name: string; currency: Currency; opening_balance: string; opening_date: string }) =>
    request<TreasuryAccount>('POST', '/treasury-accounts', body),

  operations: (f: OperationFilters = {}) => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
    return request<Operation[]>('GET', `/operations${q ? `?${q}` : ''}`)
  },
  operation: (id: string) => request<Operation>('GET', `/operations/${id}`),
  createOperation: (body: OperationInput & { id?: string }) => request<Operation>('POST', '/operations', body),
  updateOperation: (id: string, version: number, body: OperationInput) =>
    request<Operation>('PUT', `/operations/${id}`, { ...body, version }),
  deleteOperation: (id: string, version: number) => request<void>('DELETE', `/operations/${id}?version=${version}`),
  submitOperation: (id: string, version: number) => request<Operation>('POST', `/operations/${id}/submit`, { version }),
  validateOperation: (id: string, version: number) => request<Operation>('POST', `/operations/${id}/validate`, { version }),
  rejectOperation: (id: string, version: number, reason: string) =>
    request<Operation>('POST', `/operations/${id}/reject`, { version, reason }),
}

export const can = (me: Me, permission: string) => me.permissions.includes(permission)

export const PROFILE_LABELS: Record<Profile, string> = {
  PRINCIPAL_ADMIN: 'Administrateur principal',
  ADMIN: 'Administrateur délégué',
  ACCOUNTANT: 'Comptable',
  MEMBER: 'Membre',
}

export const TYPE_LABELS: Record<OperationType, string> = { SALE: 'Vente', PURCHASE: 'Achat' }
export const STATUS_LABELS: Record<OperationStatus, string> = {
  DRAFT: 'Brouillon',
  SUBMITTED: 'À valider',
  VALIDATED: 'Validée',
  REJECTED: 'Refusée',
}
