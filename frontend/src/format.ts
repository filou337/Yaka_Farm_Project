import type { Currency } from './api'

const DECIMALS: Record<Currency, number> = { EUR: 2, XOF: 0, XAF: 0 }
const CFA_PER_EUR = 655.957

/** Affichage seulement : les montants définitifs sont toujours calculés par le serveur. */
export function formatMoney(value: string | number, currency: Currency): string {
  const n = typeof value === 'string' ? Number(value) : value
  const d = DECIMALS[currency]
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)} ${currency}`
}

export function formatQty(value: string): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 }).format(Number(value))
}

/** Conversion indicative EUR <-> FCFA (parité fixe 1 EUR = 655,957 FCFA). */
export function convertHint(value: string | number, currency: Currency, cfa: Currency | null): string | null {
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return null
  if (currency === 'EUR' && cfa) return `≈ ${formatMoney(n * CFA_PER_EUR, cfa)}`
  if (currency !== 'EUR') return `≈ ${formatMoney(n / CFA_PER_EUR, 'EUR')}`
  return null
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function today(): string {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}

/** Accepte « 12,5 » comme « 12.5 » et renvoie une chaîne décimale propre, ou null si invalide. */
export function parseDecimal(input: string): string | null {
  const s = input.replace(/\s/g, '').replace(',', '.')
  return /^\d+(\.\d{1,6})?$/.test(s) ? s : null
}
