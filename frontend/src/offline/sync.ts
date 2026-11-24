// File d'envoi et synchronisation (Architecture §10).
//
// 1. La saisie est écrite localement avec sa commande, dans une même transaction.
// 2. Au retour du réseau, les commandes partent dans l'ordre de saisie.
// 3. Le serveur est idempotent : renvoyer une commande déjà reçue ne crée pas de doublon.
// 4. La commande n'est retirée qu'après réponse positive du serveur.
// 5. Une commande refusée (droits, règle métier) est gardée avec le motif, pour correction.

import { api, ApiError, type MovementInput, type Operation, type OperationInput } from '../api'
import { db, setKV, type AttachmentUpload, type OutboxEntry } from './db'

export interface SyncState {
  pending: number
  failed: number
  syncing: boolean
  lastSyncAt: string | null
  sessionExpired: boolean
}

let state: SyncState = { pending: 0, failed: 0, syncing: false, lastSyncAt: null, sessionExpired: false }
const listeners = new Set<(s: SyncState) => void>()

function emit(patch: Partial<SyncState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l(state))
}

export function subscribe(listener: (s: SyncState) => void): () => void {
  listeners.add(listener)
  listener(state)
  return () => listeners.delete(listener)
}

export function getSyncState(): SyncState {
  return state
}

export async function refreshCounts(): Promise<void> {
  try {
    const [pending, failed] = await Promise.all([
      db.outbox.where('status').equals('pending').count(),
      db.outbox.where('status').equals('failed').count(),
    ])
    emit({ pending, failed })
  } catch {
    /* stockage indisponible */
  }
}

const now = () => new Date().toISOString()

/** Enregistre une opération dans la file d'envoi (création ou correction d'une saisie non envoyée). */
export async function queueOperation(input: OperationInput & { id: string }, submit: boolean): Promise<void> {
  const existing = await db.outbox.get(input.id)
  await db.outbox.put({
    id: input.id,
    kind: 'create_operation',
    payload: input,
    submit,
    status: 'pending',
    error: null,
    attempts: 0,
    createdAt: existing?.createdAt ?? now(),
    updatedAt: now(),
  })
  await refreshCounts()
  void syncNow()
}

export async function queueMovement(input: MovementInput & { id: string }): Promise<void> {
  await db.outbox.put({
    id: input.id, kind: 'create_movement', payload: input, submit: false, status: 'pending', error: null,
    attempts: 0, createdAt: now(), updatedAt: now(),
  })
  await refreshCounts()
  void syncNow()
}

/** Justificatif à envoyer après son opération (qui peut elle-même attendre dans la file). */
export async function queueAttachment(operationId: string, blob: Blob, name: string): Promise<void> {
  await db.outbox.put({
    id: crypto.randomUUID(), kind: 'upload_attachment', payload: { operation_id: operationId, name, blob } satisfies AttachmentUpload,
    submit: false, status: 'pending', error: null, attempts: 0, createdAt: now(), updatedAt: now(),
  })
  await refreshCounts()
  void syncNow()
}

/** Supprime une saisie locale ; une opération emporte ses justificatifs en attente. */
export async function discard(id: string): Promise<void> {
  await db.transaction('rw', db.outbox, async () => {
    const entry = await db.outbox.get(id)
    await db.outbox.delete(id)
    if (entry?.kind === 'create_operation') {
      await db.outbox.filter((e) => e.kind === 'upload_attachment' && (e.payload as AttachmentUpload).operation_id === id).delete()
    }
  })
  await refreshCounts()
}

export async function retry(id: string): Promise<void> {
  await db.outbox.update(id, { status: 'pending', error: null, updatedAt: now() })
  await refreshCounts()
  void syncNow()
}

/** Une erreur réseau ou serveur indisponible : on réessaiera plus tard, sans rien perdre. */
const isTransient = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status >= 500)

async function sendOperation(entry: OutboxEntry): Promise<Operation> {
  const input = entry.payload as OperationInput
  let op = await api.createOperation({ ...input, id: entry.id })
  // Saisie corrigée après un refus : l'opération existe déjà sur le serveur, on la met à jour.
  if (entry.attempts > 0 && (op.status === 'DRAFT' || op.status === 'REJECTED')) {
    op = await api.updateOperation(op.id, op.version, input)
  }
  if (entry.submit && op.status === 'DRAFT') {
    try {
      op = await api.submitOperation(op.id, op.version)
    } catch (e) {
      // Déjà soumise lors d'un envoi précédent interrompu : on relit l'état réel.
      if (e instanceof ApiError && e.status === 409) op = await api.operation(op.id)
      else throw e
    }
  }
  return op
}

let running: Promise<void> | null = null
let again = false

export function syncNow(): Promise<void> {
  if (running) {
    again = true // une saisie arrivée pendant l'envoi part juste après
    return running
  }
  running = doSync().finally(() => {
    running = null
    if (again) {
      again = false
      void syncNow()
    }
  })
  return running
}

// À date égale, une opération part avant ses justificatifs.
const RANK: Record<OutboxEntry['kind'], number> = { create_operation: 0, create_movement: 1, upload_attachment: 2 }

async function doSync(): Promise<void> {
  if (!navigator.onLine) return
  let entries: OutboxEntry[]
  try {
    entries = (await db.outbox.where('status').equals('pending').toArray()).sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || RANK[a.kind] - RANK[b.kind],
    )
  } catch {
    return
  }
  if (entries.length === 0) return
  emit({ syncing: true })

  // Un seul onglet synchronise à la fois.
  const work = async () => {
    for (const entry of entries) {
      // L'entrée a pu être supprimée ou modifiée pendant la boucle.
      const fresh = await db.outbox.get(entry.id)
      if (!fresh || fresh.status !== 'pending') continue
      try {
        if (fresh.kind === 'create_operation') {
          const op = await sendOperation(fresh)
          await db.transaction('rw', db.outbox, db.operations, async () => {
            await db.operations.put(op)
            await db.outbox.delete(fresh.id)
          })
        } else if (fresh.kind === 'upload_attachment') {
          const att = fresh.payload as AttachmentUpload
          // Opération pas encore acceptée par le serveur (en attente ou à corriger) : le justificatif attend.
          if (await db.outbox.get(att.operation_id)) continue
          await api.uploadAttachment(att.operation_id, att.blob, att.name, fresh.id)
          await db.outbox.delete(fresh.id)
        } else {
          await api.createMovement({ ...(fresh.payload as MovementInput), id: fresh.id })
          await db.outbox.delete(fresh.id)
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          emit({ sessionExpired: true })
          return // reconnexion nécessaire : rien n'est perdu
        }
        if (isTransient(e)) return // réseau coupé en cours de route : on reprendra
        await db.outbox.update(fresh.id, {
          status: 'failed',
          error: e instanceof ApiError ? e.message : 'Erreur inattendue.',
          attempts: fresh.attempts + 1,
          updatedAt: now(),
        })
      }
    }
    const at = now()
    await setKV('lastSyncAt', at)
    emit({ lastSyncAt: at, sessionExpired: false })
  }

  try {
    if (navigator.locks) await navigator.locks.request('yakafarm-sync', work)
    else await work()
  } finally {
    emit({ syncing: false })
    await refreshCounts()
  }
}

/** Démarre les déclencheurs automatiques : retour du réseau et nouvel essai périodique. */
export function startAutoSync(): () => void {
  const onOnline = () => void syncNow()
  window.addEventListener('online', onOnline)
  const timer = window.setInterval(() => {
    if (state.pending > 0) void syncNow()
  }, 60_000)
  void refreshCounts().then(() => syncNow())
  return () => {
    window.removeEventListener('online', onOnline)
    window.clearInterval(timer)
  }
}
