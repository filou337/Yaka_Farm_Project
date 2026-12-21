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
  personal_device: boolean
  offline_days: number
}

export interface Member {
  user_id: string
  email: string
  display_name: string
  profile: Profile
  active: boolean
  has_password: boolean
  pending: boolean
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

async function request<T>(method: string, path: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
  return send<T>(method, path, body !== undefined ? JSON.stringify(body) : undefined, body !== undefined, timeoutMs)
}

const LONG = 120_000 // imports : jusqu'à 5 000 lignes contrôlées une par une

async function send<T>(method: string, path: string, body: BodyInit | undefined, json: boolean, timeoutMs = 20_000): Promise<T> {
  let res: Response
  // Réseau lent ou coupé sur le terrain : on abandonne au lieu d'attendre indéfiniment.
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), timeoutMs)
  try {
    res = await fetch(`/api${path}`, {
      signal: timeout.signal,
      method,
      credentials: 'same-origin',
      headers: {
        ...(json ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-CSRF-Token': csrfToken() } : {}),
      },
      body,
    })
  } catch {
    throw new ApiError(0, 'network', 'Connexion au serveur impossible. Vérifiez votre réseau.')
  } finally {
    clearTimeout(timer)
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
export type CampaignStatus = 'OPEN' | 'CLOSED'
export interface Campaign {
  id: string
  activity_id: string
  name: string
  start_date: string
  end_date: string | null
  status: CampaignStatus
  closed_at: string | null
  version: number
}
export interface CampaignInput { name: string; start_date: string; end_date: string | null }
export interface Result { sales: string; costs: string; net: string; operations: number }
export interface CampaignResult {
  campaign: Campaign
  result: Result
  provisional: boolean
  harvests: { product_id: string; name: string; unit: string; quantity: string }[]
  unit_cost: string | null
  unit_cost_note: 'no_harvest' | 'several_products' | null
}
export interface ActivityResult {
  activity_id: string | null
  name: string
  active: boolean
  total: Result
  outside_campaigns: Result
  campaigns: CampaignResult[]
}
export interface Results { currency: Currency; activities: ActivityResult[] }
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
  campaign_id?: string | null
  location_id: string | null
  category: string | null
  counterparty: string | null
  note: string | null
  executor_id: string | null
  funder_id: string | null
  lines: LineInput[]
}

export interface Attachment { id: string; filename: string; content_type: string; size: number; created_at: string }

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
  attachments?: Attachment[] // absent pour une opération lue sur l'appareil hors ligne
}

// Droits délégués
export type PermModule = 'ACCESS' | 'FINANCE' | 'OPERATIONS' | 'STOCKS' | 'IMPORTS' | 'REPORTS'
export type PermAction = 'READ' | 'WRITE' | 'VALIDATE' | 'EXPORT' | 'SHARE'
export type PermScope = 'SELF' | 'PROJECT'
export interface Grant { module: PermModule; action: PermAction; scope: PermScope; effect: 'ALLOW' | 'DENY' }
export interface Permissions {
  user_id: string
  display_name: string
  profile: Profile
  editable: boolean
  acl_version: number
  grants: Grant[]
  defaults: Grant[]
  effective: string[]
}

// Espace Comptes et finances
export type TransferStatus = 'SUBMITTED' | 'VALIDATED' | 'REJECTED' | 'CANCELLED'
export interface Transfer {
  id: string
  status: TransferStatus
  version: number
  transfer_date: string
  from_account_id: string
  to_account_id: string
  amount_sent: string
  amount_received: string
  note: string | null
  author_id: string
  decided_by: string | null
  decided_at: string | null
  reason: string | null
  created_at: string
}
export interface TransferInput { from_account_id: string; to_account_id: string; amount_sent: string; transfer_date: string; note: string | null }
export type LedgerKind = 'SALE' | 'PURCHASE' | 'TRANSFER' | 'TRANSFER_CANCEL'
export interface LedgerLine {
  entry_id: string
  paid_on: string
  direction: 'IN' | 'OUT'
  amount: string
  balance: string
  kind: LedgerKind
  label: string
  operation_id: string | null
  transfer_id: string | null
}
export interface Ledger {
  account_id: string
  account_name: string
  currency: Currency
  date_from: string | null
  date_to: string
  opening: string
  closing: string
  total_in: string
  total_out: string
  lines: LedgerLine[]
}
export interface MemberTotals { currency: Currency; funded: string; sales: string; purchases: string }
export interface MemberAccount {
  participant_id: string
  display_name: string
  is_me: boolean
  totals: MemberTotals[]
  validated_count: number
  pending_count: number
}

export interface Location { id: string; name: string; active: boolean }
export type MovementKind = 'PURCHASE' | 'SALE' | 'HARVEST' | 'LOSS' | 'ADJUSTMENT'
export interface StockBalance {
  product_id: string
  product_name: string
  unit: string
  location_id: string
  location_name: string
  quantity: string
  value: string
  unit_cost: string
}
export interface ProductStock {
  product_id: string
  product_name: string
  unit: string
  quantity: string
  value: string
  alert_threshold: string | null
  low: boolean
}
export interface StockState { valuation_currency: Currency; balances: StockBalance[]; products: ProductStock[] }
export interface StockMovement {
  id: string
  product_id: string
  location_id: string
  kind: MovementKind
  direction: 'IN' | 'OUT'
  quantity: string
  unit_cost: string
  value: string
  operation_line_id: string | null
  mov_date: string
  reason: string | null
  author_id: string
}
export interface MovementInput {
  id?: string
  kind: 'HARVEST' | 'LOSS' | 'ADJUSTMENT'
  product_id: string
  location_id: string
  mov_date: string
  quantity?: string
  counted_quantity?: string
  value?: string
  currency?: Currency
  campaign_id?: string
  reason?: string
}

export interface Flows { sales: string; purchases: string; net: string }
export interface Dashboard {
  currency: Currency
  date_from: string | null
  date_to: string
  totals: Flows
  by_currency: (Flows & { currency: Currency })[]
  by_activity: (Flows & { activity_id: string | null; name: string })[]
  by_month: (Flows & { month: string })[]
  treasury: { account_id: string; name: string; currency: Currency; balance: string; converted: string }[]
  treasury_total: string
  pending_validation: number
  drafts: number
  rejected: number
  stock_value: string | null
  low_stock_count: number | null
}

export type ImportKind = 'OPERATIONS' | 'STOCK_OPENING'
export type ImportRowStatus = 'PENDING' | 'READY' | 'ERROR' | 'DUPLICATE' | 'IMPORTED'
export interface ImportField { key: string; label: string; required: boolean; allow_default: boolean }
export interface ImportRow { line_no: number; raw: Record<string, string>; status: ImportRowStatus; errors: string[] | null }
export interface ImportBatch {
  id: string
  kind: ImportKind
  status: 'DRAFT' | 'CONFIRMED' | 'CANCELLED'
  filename: string
  headers: string[]
  mapping: Record<string, string>
  defaults: Record<string, string>
  fields: ImportField[]
  row_count: number
  counts: Partial<Record<ImportRowStatus, number>>
  rows: ImportRow[] | null
}

export interface OperationFilters {
  type?: OperationType
  status?: OperationStatus
  activity_id?: string
  campaign_id?: string
  from?: string
  to?: string
}

export const api = {
  me: () => request<Me>('GET', '/auth/me'),
  login: (email: string, password: string, personal_device: boolean) =>
    request<Me>('POST', '/auth/login', { email, password, personal_device }),
  logout: () => request<void>('POST', '/auth/logout'),
  activate: (token: string, password: string) => request<void>('POST', '/auth/activate', { token, password }),
  register: (email: string, display_name: string, password: string, admin_code = '') =>
    request<{ message: string; admin?: boolean }>('POST', '/auth/register', { email, display_name, password, admin_code }),
  forgot: (email: string) => request<{ message: string }>('POST', '/auth/forgot', { email }),
  changePassword: (current_password: string, new_password: string) =>
    request<void>('POST', '/auth/password', { current_password, new_password }),
  members: () => request<Member[]>('GET', '/members'),
  createMember: (email: string, display_name: string, profile: Profile) =>
    request<MemberCreated>('POST', '/members', { email, display_name, profile }),
  deactivateMember: (userId: string) => request<Member>('POST', `/members/${userId}/deactivate`),
  reactivateMember: (userId: string) => request<Member>('POST', `/members/${userId}/reactivate`),
  approveMember: (userId: string, profile: Profile) => request<Member>('POST', `/members/${userId}/approve`, { profile }),
  rejectMember: (userId: string) => request<void>('POST', `/members/${userId}/reject`),
  permissions: (userId: string) => request<Permissions>('GET', `/members/${userId}/permissions`),
  setPermissions: (userId: string, acl_version: number, grants: Grant[]) =>
    request<Permissions>('PUT', `/members/${userId}/permissions`, { acl_version, grants }),
  anonymizeMember: (userId: string) => request<Member>('POST', `/members/${userId}/anonymize`, { confirm: 'ANONYMISER' }),
  activationLink: (userId: string) => request<MemberCreated>('POST', `/members/${userId}/activation-link`),

  project: () => request<ProjectInfo>('GET', '/project'),
  setCfaCurrency: (cfa_currency: Currency) => request<ProjectInfo>('PATCH', '/project', { cfa_currency }),
  participants: () => request<Participant[]>('GET', '/participants'),
  activities: () => request<Activity[]>('GET', '/activities'),
  createActivity: (name: string) => request<Activity>('POST', '/activities', { name }),
  campaigns: () => request<Campaign[]>('GET', '/campaigns'),
  createCampaign: (body: CampaignInput & { activity_id: string }) => request<Campaign>('POST', '/campaigns', body),
  updateCampaign: (id: string, version: number, body: CampaignInput) => request<Campaign>('PUT', `/campaigns/${id}`, { ...body, version }),
  closeCampaign: (id: string, version: number) => request<Campaign>('POST', `/campaigns/${id}/close`, { version }),
  reopenCampaign: (id: string, version: number, reason: string) =>
    request<Campaign>('POST', `/campaigns/${id}/reopen`, { version, reason }),
  results: (currency: Currency) => request<Results>('GET', `/results?currency=${currency}`),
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

  uploadAttachment: (opId: string, file: Blob, name: string, id?: string) => {
    const form = new FormData()
    form.append('file', file, name)
    if (id) form.append('id', id) // identifiant de l'appareil : un renvoi ne crée pas de doublon
    return send<Attachment>('POST', `/operations/${opId}/attachments`, form, false, LONG)
  },
  deleteAttachment: (id: string) => request<void>('DELETE', `/attachments/${id}`),

  dashboard: (f: { currency: Currency; from?: string; to?: string; activity_id?: string }) => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
    return request<Dashboard>('GET', `/dashboard?${q}`)
  },
  imports: () => request<ImportBatch[]>('GET', '/imports'),
  importBatch: (id: string) => request<ImportBatch>('GET', `/imports/${id}`),
  uploadImport: (kind: ImportKind, file: File) => {
    const form = new FormData()
    form.append('kind', kind)
    form.append('file', file)
    return send<ImportBatch>('POST', '/imports', form, false, LONG)
  },
  previewImport: (id: string, mapping: Record<string, string>, defaults: Record<string, string>) =>
    request<ImportBatch>('POST', `/imports/${id}/preview`, { mapping, defaults }, LONG),
  confirmImport: (id: string) => request<{ imported: number; skipped: number }>('POST', `/imports/${id}/confirm`, undefined, LONG),
  validateImport: (id: string) =>
    request<{ validated: number; failed: { line_no: number; message: string }[] }>('POST', `/imports/${id}/validate`, undefined, LONG),
  cancelImport: (id: string) => request<void>('DELETE', `/imports/${id}`),
  locations: () => request<Location[]>('GET', '/locations'),
  createLocation: (name: string) => request<Location>('POST', '/locations', { name }),
  stocks: () => request<StockState>('GET', '/stocks'),
  movements: (f: { product_id?: string; location_id?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
    return request<StockMovement[]>('GET', `/stock-movements${q ? `?${q}` : ''}`)
  },
  createMovement: (body: MovementInput) => request<StockMovement>('POST', '/stock-movements', body),
  setThreshold: (productId: string, alert_threshold: string | null) =>
    request<{ ok: boolean }>('PATCH', `/products/${productId}/threshold`, { alert_threshold }),
  transfers: () => request<Transfer[]>('GET', '/finance/transfers'),
  createTransfer: (body: TransferInput) => request<Transfer>('POST', '/finance/transfers', body),
  validateTransfer: (id: string, version: number) => request<Transfer>('POST', `/finance/transfers/${id}/validate`, { version }),
  rejectTransfer: (id: string, version: number, reason: string) =>
    request<Transfer>('POST', `/finance/transfers/${id}/reject`, { version, reason }),
  cancelTransfer: (id: string, version: number, reason: string) =>
    request<Transfer>('POST', `/finance/transfers/${id}/cancel`, { version, reason }),
  ledger: (accountId: string, f: { from?: string; to?: string }) => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
    return request<Ledger>('GET', `/finance/accounts/${accountId}/ledger${q ? `?${q}` : ''}`)
  },
  memberAccounts: () => request<MemberAccount[]>('GET', '/finance/members'),
  memberOperations: (participantId: string) => request<Operation[]>('GET', `/finance/members/${participantId}/operations`),
}

export const can = (me: Me, permission: string) => me.permissions.includes(permission)

/** Export du projet : droit d'export + lecture du module concerné (le serveur vérifie de toute façon). */
export const canExport = (me: Me, module: 'OPERATIONS' | 'FINANCE' | 'STOCKS') =>
  can(me, 'REPORTS:EXPORT:PROJECT') && can(me, `${module}:READ:PROJECT`)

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

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  PURCHASE: 'Achat',
  SALE: 'Vente',
  HARVEST: 'Récolte',
  LOSS: 'Perte',
  ADJUSTMENT: 'Inventaire',
}

export const isNetworkError = (e: unknown) => e instanceof ApiError && e.status === 0

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  SUBMITTED: 'À valider',
  VALIDATED: 'Validé',
  REJECTED: 'Refusé',
  CANCELLED: 'Annulé',
}
