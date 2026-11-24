// Stockage local (IndexedDB) pour le travail hors ligne — Architecture §4, §9 et §10.
//
// Règles :
// - uniquement sur un appareil personnel ; un appareil partagé ne garde rien ;
// - jamais de mot de passe ni de jeton de session (le cookie de session reste HttpOnly) ;
// - une saisie et sa commande d'envoi sont écrites ensemble ; la commande n'est effacée
//   qu'après accusé de réception du serveur ;
// - limite V1 : les données locales ne sont pas chiffrées (à décider après le pilote).

import Dexie, { type Table } from 'dexie'
import type { Me, MovementInput, Operation, OperationInput } from '../api'

export type OutboxKind = 'create_operation' | 'create_movement' | 'upload_attachment'

/** Justificatif en attente : le fichier (déjà réduit) est gardé tel quel dans IndexedDB. */
export interface AttachmentUpload {
  operation_id: string
  name: string
  blob: Blob
}
export type OutboxStatus = 'pending' | 'failed'

export interface OutboxEntry {
  id: string // identifiant de l'entité créée (opération ou mouvement), fourni au serveur
  kind: OutboxKind
  payload: OperationInput | MovementInput | AttachmentUpload
  submit: boolean // opération : soumettre pour validation après création
  status: OutboxStatus
  error: string | null
  attempts: number
  createdAt: string
  updatedAt: string
}

interface KV {
  key: string
  value: unknown
}

class YakaDB extends Dexie {
  kv!: Table<KV, string>
  operations!: Table<Operation, string>
  outbox!: Table<OutboxEntry, string>

  constructor() {
    super('yakafarm')
    this.version(1).stores({
      kv: '&key',
      operations: '&id, op_date, status',
      outbox: '&id, createdAt, status',
    })
  }
}

export const db = new YakaDB()

export async function getKV<T>(key: string): Promise<T | undefined> {
  try {
    return (await db.kv.get(key))?.value as T | undefined
  } catch {
    return undefined // stockage indisponible (navigation privée…) : l'appli marche en ligne
  }
}

export async function setKV(key: string, value: unknown): Promise<void> {
  try {
    await db.kv.put({ key, value })
  } catch {
    /* stockage indisponible */
  }
}

export interface OfflineIdentity {
  me: Me
  verifiedAt: string // dernière vérification en ligne de la session et des droits
}

/** Efface toutes les données locales (déconnexion, appareil partagé, changement d'utilisateur). */
export async function wipeLocalData(): Promise<void> {
  try {
    await db.transaction('rw', db.kv, db.operations, db.outbox, async () => {
      await Promise.all([db.kv.clear(), db.operations.clear(), db.outbox.clear()])
    })
  } catch {
    /* rien à effacer */
  }
}

/** Mémorise l'identité vérifiée en ligne. Change d'utilisateur ? on efface tout d'abord. */
export async function rememberIdentity(me: Me): Promise<void> {
  const previous = await getKV<OfflineIdentity>('identity')
  if (previous && previous.me.user_id !== me.user_id) await wipeLocalData()
  await setKV('identity', { me, verifiedAt: new Date().toISOString() } satisfies OfflineIdentity)
}

export async function pendingCount(): Promise<number> {
  try {
    return await db.outbox.count()
  } catch {
    return 0
  }
}
