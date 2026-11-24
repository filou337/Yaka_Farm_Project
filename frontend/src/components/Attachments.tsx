import { useRef, useState } from 'react'
import { api, ApiError, type Attachment } from '../api'

const MAX_BYTES = 5 * 1024 * 1024
const MAX_SIDE = 2000

/** Réduit une photo sur l'appareil avant l'envoi (≈ 0,5 Mo au lieu de 5 à 8 Mo) : plus rapide sur un réseau lent. */
async function shrink(file: File): Promise<{ blob: Blob; name: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return { blob: file, name: file.name }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
    if (!blob) return { blob: file, name: file.name }
    return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' }
  } catch {
    return { blob: file, name: file.name } // format non lisible par le navigateur : le serveur tranchera
  }
}

const sizeText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`)

interface Props {
  operationId: string
  items: Attachment[] | undefined
  canAdd: boolean
  canDelete: boolean
  online: boolean
  onChange: () => void
}

export function Attachments({ operationId, items, canAdd, canDelete, online, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)

  async function add(files: FileList | null) {
    if (!files?.length) return
    setError('')
    for (const file of Array.from(files)) {
      setBusy(`Envoi de ${file.name}…`)
      try {
        const { blob, name } = await shrink(file)
        if (blob.size > MAX_BYTES) throw new ApiError(413, 'file_too_large', `${file.name} : fichier trop lourd (5 Mo au maximum).`)
        await api.uploadAttachment(operationId, blob, name)
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Envoi impossible.')
        break
      }
    }
    setBusy('')
    if (input.current) input.current.value = ''
    onChange()
  }

  async function remove(id: string) {
    setError('')
    setBusy('Suppression…')
    try {
      await api.deleteAttachment(id)
      setConfirm(null)
      onChange()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Suppression impossible.')
    } finally {
      setBusy('')
    }
  }

  const list = items ?? []
  return (
    <section className="card attachments" aria-labelledby="att-title">
      <div className="att-head">
        <div>
          <h2 id="att-title">Justificatifs</h2>
          <p className="muted small">Photo du reçu ou facture en PDF. 5 Mo au maximum par fichier.</p>
        </div>
        {canAdd && online && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="sr-only"
              id={`att-${operationId}`}
              onChange={(e) => void add(e.target.files)}
              disabled={!!busy}
            />
            <label htmlFor={`att-${operationId}`} className={`btn btn-secondary ${busy ? 'is-disabled' : ''}`}>
              📎 Ajouter une photo ou un PDF
            </label>
          </>
        )}
      </div>
      {busy && <p className="muted small" role="status">{busy}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {items === undefined && <p className="muted small">Justificatifs visibles une fois connecté.</p>}
      {items !== undefined && list.length === 0 && <p className="muted small">Aucun justificatif.</p>}
      {list.length > 0 && (
        <ul className="att-list">
          {list.map((a) => {
            const url = `/api/attachments/${a.id}`
            const image = a.content_type.startsWith('image/')
            return (
              <li key={a.id} className="att-item">
                <a href={url} target={image ? '_blank' : undefined} rel="noopener" download={image ? undefined : a.filename} className="att-thumb">
                  {image ? <img src={url} alt={`Justificatif ${a.filename}`} loading="lazy" /> : <span aria-hidden="true">PDF</span>}
                </a>
                <div className="att-meta">
                  <span className="ellipsis">{a.filename}</span>
                  <span className="muted small">{sizeText(a.size)}</span>
                  {canDelete && online && (confirm === a.id ? (
                    <span className="row-actions">
                      <button type="button" className="btn btn-danger btn-sm" disabled={!!busy} onClick={() => void remove(a.id)}>
                        Supprimer
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>
                        Garder
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm danger-text att-del" onClick={() => setConfirm(a.id)}>
                      Retirer
                    </button>
                  ))}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
