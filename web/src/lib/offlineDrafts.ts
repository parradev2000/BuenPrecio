import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type OfflineDraft<T = unknown> = {
  key: string;
  businessId: string;
  sheetId: string | null;
  payload: T;
  savedAt: number;
};

interface DraftsDB extends DBSchema {
  drafts: {
    key: string;
    value: OfflineDraft;
  };
}

let dbPromise: Promise<IDBPDatabase<DraftsDB>> | null = null;

function getDb(): Promise<IDBPDatabase<DraftsDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DraftsDB>('buenprecio-finance', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

/** Clave del borrador local: por ficha existente o una ranura para fichas nuevas por negocio. */
export function draftKey(businessId: string, sheetId: string | null): string {
  return `${businessId}:${sheetId ?? 'new'}`;
}

/** Guarda un borrador en IndexedDB. Si el navegador no lo permite, falla en silencio. */
export async function saveOfflineDraft<T>(draft: OfflineDraft<T>): Promise<boolean> {
  try {
    const db = await getDb();
    await db.put('drafts', draft as OfflineDraft);
    return true;
  } catch {
    return false;
  }
}

export async function loadOfflineDraft<T>(key: string): Promise<OfflineDraft<T> | null> {
  try {
    const db = await getDb();
    const draft = await db.get('drafts', key);
    return (draft as OfflineDraft<T> | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function deleteOfflineDraft(key: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('drafts', key);
  } catch {
    // IndexedDB no disponible: nada que limpiar.
  }
}
