import { useRef, useState } from 'react'
import { api, ApiError, type Attachment } from '../api'
import type { AttachmentUpload } from '../offline/db'
import { useOutbox } from '../offline/hooks'
import { discard, queueAttachment, retry } from '../offline/sync'
import { MAX_BYTES, shrink, sizeText } from '../attachmentFiles'

interface Props {
  operationId: string
  items: Attachment[] | undefined
  canAdd: boolean
  canDelete: boolean
  online: boolean
  /** Appareil personnel : sans réseau, les fichiers attendent dans la file d'envoi. */
  queueable?: boolean
  /** Opération pas encore envoyée : les fichiers passent toujours par la file. */
  forceQueue?: boolean
  onChange: () => void
}

export function Attachments({ operationId, items, canAdd, canDelete, online, queueable = false, forceQueue = false, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const queued = useOutbox().filter(
    (e) => e.kind === 'upload_attachment' && (e.payload as AttachmentUpload).operation_id === operationId,
  )
  const useQueue = forceQueue || (queueable && !online)

  async function add(files: FileList | null) {
    if (!files?.length) return
    setError('')
    for (const file of Array.from(files)) {
      setBusy(`Envoi de ${file.name}…`)
      try {
        const { blob, name } = await shrink(file)
        if (blob.size > MAX_BYTES) throw new ApiError(413, 'file_too_large', `${file.name} : fichier trop lourd (5 Mo au maximum).`)
        if (useQueue) await queueAttachment(operationId, blob, name)
        else await api.uploadAttachment(operationId, blob, name)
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
        {canAdd && (online || useQueue) && (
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
      {queued.length > 0 && (
        <ul className="pending-list att-pending" aria-label="Justificatifs en attente d’envoi">
          {queued.map((e) => {
            const p = e.payload as AttachmentUpload
            return (
              <li key={e.id}>
                <div className="pending-main">
                  <span className="ellipsis">📎 {p.name}</span>
                  <span className="muted small">{sizeText(p.blob.size)}</span>
                </div>
                {e.status === 'failed' ? (
                  <>
                    <p className="error-text small">Refusé : {e.error}</p>
                    <div className="row-actions">
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!online} onClick={() => void retry(e.id)}>
                        Réessayer
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void discard(e.id)}>
                        Supprimer
                      </button>
                    </div>
                  </>
                ) : (
                  <span className="row-actions">
                    <span className="badge badge-info">En attente d’envoi</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void discard(e.id)}>
                      Retirer
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {items === undefined && queued.length === 0 && <p className="muted small">Justificatifs visibles une fois connecté.</p>}
      {items !== undefined && list.length === 0 && queued.length === 0 && <p className="muted small">Aucun justificatif.</p>}
      {list.length > 0 && (
        <ul className="att-list">
          {list.map((a) => {
            const url = `/api/attachments/${a.id}`
            const image = a.content_type.startsWith('image/')
            return (
              <li key={a.id} className="att-item">
                <a href={url} target={image ? '_blank' : undefined} rel="noopener" download={image ? undefined : a.filename} className="att-thumb">
                  {image && online ? (
                    <img src={url} alt={`Justificatif ${a.filename}`} loading="lazy" />
                  ) : (
                    // Hors ligne, les fichiers du serveur ne sont pas gardés sur l'appareil (données privées).
                    <span aria-hidden="true">{image ? 'Photo' : 'PDF'}</span>
                  )}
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
