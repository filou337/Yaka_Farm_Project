import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { db, type OutboxEntry } from './db'
import { getSyncState, subscribe, type SyncState } from './sync'

export function useSyncState(): SyncState {
  const [s, setS] = useState(getSyncState())
  useEffect(() => subscribe(setS), [])
  return s
}

/** Saisies en attente d'envoi, mises à jour en direct. */
export function useOutbox(): OutboxEntry[] {
  const [entries, setEntries] = useState<OutboxEntry[]>([])
  useEffect(() => {
    const sub = liveQuery(() => db.outbox.orderBy('createdAt').reverse().toArray()).subscribe({
      next: setEntries,
      error: () => setEntries([]),
    })
    return () => sub.unsubscribe()
  }, [])
  return entries
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}
