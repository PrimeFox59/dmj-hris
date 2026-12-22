import type { AttendanceRecord } from '../types';

const DB_NAME = 'prime_hris_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'attendance_queue';
export const OFFLINE_QUEUE_CHANGED_EVENT = 'prime_hris_offline_queue_changed';

export type OfflineQueueItemStatus = 'PENDING' | 'SYNCING' | 'FAILED';

export interface OfflineAttendanceQueueItem {
  queueId: string;
  employeeId: string;
  record: AttendanceRecord;
  capturedAtIso: string;
  capturedDate: string; // YYYY-MM-DD WIB
  capturedTime: string; // HH:mm:ss WIB
  capturedAtMs: number;
  attempts: number;
  lastError?: string;
  lastAttemptAt?: string;
  status: OfflineQueueItemStatus;
}

export interface OfflineFlushResult {
  syncedItems: Array<{ queueId: string; item: OfflineAttendanceQueueItem; response: any }>;
  removedConflictCount: number;
  failedCount: number;
  remainingCount: number;
  authPaused: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let flushInProgressPromise: Promise<OfflineFlushResult> | null = null;

function notifyQueueChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_CHANGED_EVENT));
  }
}

function openQueueDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB tidak tersedia pada browser ini.'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'queueId' });
          store.createIndex('capturedAtMs', 'capturedAtMs', { unique: false });
          store.createIndex('employeeId', 'employeeId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(new Error(request.error?.message || 'Gagal membuka penyimpanan antrean offline (IndexedDB).'));
      };
    } catch (err: any) {
      dbPromise = null;
      reject(new Error(err?.message || 'Gagal menginisialisasi penyimpanan antrean offline (IndexedDB).'));
    }
  });
  return dbPromise;
}

function formatWibDateAndTime(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
  const time = d
    .toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    .replace(/\./g, ':');
  return { date, time };
}

function putQueueItem(item: OfflineAttendanceQueueItem): Promise<void> {
  return openQueueDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new Error(tx.error?.message || 'Gagal menyimpan data ke antrean offline.'));
        tx.onabort = () => reject(new Error(tx.error?.message || 'Transaksi penyimpanan antrean offline dibatalkan (kuota mungkin penuh).'));
      })
  );
}

export function isRetryableNetworkError(err: any): boolean {
  const status = typeof err?.status === 'number' ? err.status : undefined;
  if (status !== undefined && [400, 401, 403, 404, 409, 422].includes(status)) {
    return false;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  if (err?.name === 'AbortError' || err?.name === 'TypeError') {
    return true;
  }
  if (status !== undefined && (status === 0 || status === 408 || status === 429 || (status >= 500 && status <= 599))) {
    return true;
  }
  const msg = String(err?.message || '').toLowerCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('aborted') ||
    msg.includes('timeout') ||
    msg.includes('offline')
  ) {
    return true;
  }
  return false;
}

export async function enqueueOfflineAttendance(
  record: AttendanceRecord,
  capturedAtMs: number
): Promise<OfflineAttendanceQueueItem> {
  const safeMs = Number.isFinite(capturedAtMs) ? capturedAtMs : Date.now();
  const { date: capturedDate, time: capturedTime } = formatWibDateAndTime(safeMs);
  const capturedAtIso = new Date(safeMs).toISOString();
  const queueId = `OFFLINE-${record.employeeId}-${record.attendanceType || 'ATT'}-${safeMs}-${Math.random().toString(36).slice(2, 8)}`;

  const offlineRecord: AttendanceRecord = {
    ...record,
    isOfflineSync: true,
    offlineQueueId: queueId,
    offlineCapturedAt: capturedAtIso,
    offlineCapturedDate: capturedDate,
    offlineCapturedTime: capturedTime
  };

  const item: OfflineAttendanceQueueItem = {
    queueId,
    employeeId: record.employeeId,
    record: offlineRecord,
    capturedAtIso,
    capturedDate,
    capturedTime,
    capturedAtMs: safeMs,
    attempts: 0,
    status: 'PENDING'
  };

  await putQueueItem(item);
  notifyQueueChanged();
  return item;
}

export async function getOfflineQueue(employeeId?: string): Promise<OfflineAttendanceQueueItem[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<OfflineAttendanceQueueItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error || new Error('Gagal membaca antrean offline.'));
    });
    const filtered = employeeId ? items.filter((item) => item.employeeId === employeeId) : items;
    return filtered.sort((a, b) => a.capturedAtMs - b.capturedAtMs);
  } catch (err) {
    console.warn('[OfflineQueue] Read failed:', err);
    return [];
  }
}

export async function removeOfflineQueueItem(queueId: string): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(queueId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus item antrean offline.'));
  });
  notifyQueueChanged();
}

export function subscribeOfflineQueue(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handler);
  return () => {
    window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handler);
  };
}

export async function flushOfflineQueue(
  sendFn: (record: AttendanceRecord) => Promise<any>,
  options?: { force?: boolean; includeFailed?: boolean; employeeId?: string }
): Promise<OfflineFlushResult> {
  if (flushInProgressPromise) {
    return flushInProgressPromise;
  }

  flushInProgressPromise = (async (): Promise<OfflineFlushResult> => {
    const syncedItems: Array<{ queueId: string; item: OfflineAttendanceQueueItem; response: any }> = [];
    let removedConflictCount = 0;
    let failedCount = 0;
    let authPaused = false;

    const allItems = await getOfflineQueue(options?.employeeId);
    if (allItems.length === 0) {
      return { syncedItems, removedConflictCount, failedCount, remainingCount: 0, authPaused };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine && !options?.force) {
      return {
        syncedItems,
        removedConflictCount,
        failedCount,
        remainingCount: allItems.length,
        authPaused
      };
    }

    for (const item of allItems) {
      if (item.status === 'FAILED' && !options?.includeFailed) {
        continue;
      }

      const syncingItem: OfflineAttendanceQueueItem = {
        ...item,
        status: 'SYNCING',
        lastAttemptAt: new Date().toISOString()
      };
      await putQueueItem(syncingItem);
      notifyQueueChanged();

      try {
        const res = await sendFn(item.record);
        if (res?.success === true) {
          await removeOfflineQueueItem(item.queueId);
          syncedItems.push({ queueId: item.queueId, item, response: res });
          continue;
        }
        const unexpectedErr: any = new Error(res?.error || 'Respons server tidak mengonfirmasi sinkronisasi offline.');
        if (typeof res?.status === 'number') unexpectedErr.status = res.status;
        throw unexpectedErr;
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : undefined;
        const message = err?.message || 'Gagal menyinkronkan presensi offline.';

        if (status === 409) {
          await removeOfflineQueueItem(item.queueId);
          removedConflictCount += 1;
          continue;
        }

        if (status === 401) {
          await putQueueItem({
            ...item,
            status: 'PENDING',
            attempts: item.attempts + 1,
            lastError: message,
            lastAttemptAt: new Date().toISOString()
          });
          notifyQueueChanged();
          authPaused = true;
          break;
        }

        if (isRetryableNetworkError(err)) {
          await putQueueItem({
            ...item,
            status: 'PENDING',
            attempts: item.attempts + 1,
            lastError: message,
            lastAttemptAt: new Date().toISOString()
          });
          notifyQueueChanged();
          break;
        }

        // Non-retryable 4xx (400/403/422 etc.): keep safely as FAILED for review
        await putQueueItem({
          ...item,
          status: 'FAILED',
          attempts: item.attempts + 1,
          lastError: message,
          lastAttemptAt: new Date().toISOString()
        });
        notifyQueueChanged();
        failedCount += 1;
      }
    }

    const remaining = await getOfflineQueue(options?.employeeId);
    return {
      syncedItems,
      removedConflictCount,
      failedCount,
      remainingCount: remaining.length,
      authPaused
    };
  })();

  try {
    return await flushInProgressPromise;
  } finally {
    flushInProgressPromise = null;
  }
}
