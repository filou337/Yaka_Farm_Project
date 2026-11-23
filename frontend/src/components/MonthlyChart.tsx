import { useEffect, useRef, useState } from 'react'
import type { Currency } from '../api'
import { formatMoney } from '../format'

export interface MonthPoint {
  month: string // AAAA-MM
  sales: number
  purchases: number
}

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`

const H = 240
const PAD = { top: 16, right: 8, bottom: 28, left: 56 }
const BAR = 20 // <= 24 px
const GAP = 2 // espace de surface entre deux barres voisines

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

function compact(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  if (v >= 10_000) return `${Math.round(v / 1000).toLocaleString('fr-FR')} k`
  return v.toLocaleString('fr-FR')
}

/** Colonne à extrémité arrondie (4 px), carrée sur la ligne de base. */
function column(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return ''
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export function MonthlyChart({ data, currency }: { data: MonthPoint[]; currency: Currency }) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  // Le SVG est dessiné à la taille réelle du conteneur : les textes gardent leur taille en pixels.
  const plotRef = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(640)
  useEffect(() => {
    const el = plotRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [asTable])

  const max = niceMax(Math.max(0, ...data.flatMap((d) => [d.sales, d.purchases])))
  const ticks = [0, max / 2, max]
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  const band = innerW / Math.max(1, data.length)
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH
  const step = Math.ceil(data.length / Math.max(2, Math.floor(innerW / 72))) // libellés espacés d'au moins 72 px

  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <div>
          <h2>Ventes et achats par mois</h2>
          <p className="muted small">Opérations validées, en {currency}</p>
        </div>
        <div className="chart-tools">
          <ul className="legend" aria-label="Légende">
            <li>
              <span className="swatch swatch-in" aria-hidden="true" /> Ventes
            </li>
            <li>
              <span className="swatch swatch-out" aria-hidden="true" /> Achats
            </li>
          </ul>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsTable((t) => !t)}>
            {asTable ? 'Voir le graphique' : 'Voir en tableau'}
          </button>
        </div>
      </figcaption>

      {asTable ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mois</th>
                <th className="num">Ventes</th>
                <th className="num">Achats</th>
                <th className="num">Solde</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.month}>
                  <td>{monthLabel(d.month)}</td>
                  <td className="num">{formatMoney(d.sales, currency)}</td>
                  <td className="num">{formatMoney(d.purchases, currency)}</td>
                  <td className="num">{formatMoney(d.sales - d.purchases, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart-plot" ref={plotRef} onMouseLeave={() => setHover(null)}>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Graphique des ventes et achats par mois ; détail disponible en tableau">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
                <text x={PAD.left - 8} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
                  {compact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = PAD.left + band * i + band / 2
              const w = Math.min(BAR, (band - 8 - GAP) / 2)
              return (
                <g key={d.month}>
                  {hover === i && <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} className="hover-band" />}
                  <path d={column(cx - GAP / 2 - w, y(d.sales), w, y(0) - y(d.sales))} className="bar-in" />
                  <path d={column(cx + GAP / 2, y(d.purchases), w, y(0) - y(d.purchases))} className="bar-out" />
                  {i % step === 0 && (
                    <text x={cx} y={H - 8} className="tick" textAnchor="middle">
                      {monthLabel(d.month)}
                    </text>
                  )}
                  {/* Zone de survol plus large que les barres */}
                  <rect
                    x={PAD.left + band * i}
                    y={PAD.top}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${monthLabel(d.month)} : ventes ${formatMoney(d.sales, currency)}, achats ${formatMoney(d.purchases, currency)}`}
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                  />
                </g>
              )
            })}
          </svg>
          {hover !== null && data[hover] && (
            <div className="tooltip" style={{ left: `${Math.min(85, Math.max(15, ((PAD.left + band * (hover + 0.5)) / W) * 100))}%` }} role="status">
              <strong>{monthLabel(data[hover].month)}</strong>
              <span>
                <span className="swatch swatch-in" aria-hidden="true" /> Ventes {formatMoney(data[hover].sales, currency)}
              </span>
              <span>
                <span className="swatch swatch-out" aria-hidden="true" /> Achats {formatMoney(data[hover].purchases, currency)}
              </span>
              <span className="muted">Solde {formatMoney(data[hover].sales - data[hover].purchases, currency)}</span>
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
