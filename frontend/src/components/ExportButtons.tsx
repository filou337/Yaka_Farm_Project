/** Liens de téléchargement Excel / CSV. Le serveur vérifie les droits et inscrit chaque export au journal. */
export function ExportButtons({ path, params = {}, label = 'Exporter' }: { path: string; params?: Record<string, string | undefined>; label?: string }) {
  const url = (format: string) => {
    const q = new URLSearchParams(Object.entries({ ...params, format }).filter(([, v]) => v) as [string, string][])
    return `/api/exports/${path}?${q.toString()}`
  }
  return (
    <span className="export-group" role="group" aria-label={label}>
      <span className="muted small">{label}</span>
      <a className="btn btn-secondary btn-sm" href={url('xlsx')} download>
        Excel
      </a>
      <a className="btn btn-secondary btn-sm" href={url('csv')} download>
        CSV
      </a>
    </span>
  )
}

