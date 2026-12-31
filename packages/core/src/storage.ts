import { sha256Hex } from './math.js';

export type StorageBackend = 'cache-api' | 'indexeddb' | 'memory' | 'none';

export interface StoredAsset {
  bytes: Uint8Array;
  fromCache: boolean;
  backend: StorageBackend;
}

const CACHE_NAME = 'webrag-assets-v1';
const IDB_NAME = 'webrag-store';
const IDB_STORE = 'blobs';

function hasCacheApi(): boolean {
  return typeof globalThis !== 'undefined' && 'caches' in globalThis && typeof globalThis.caches?.open === 'function';
}

function hasIndexedDb(): boolean {
  return typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB !== undefined;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key: string): Promise<Uint8Array | null> {
  const db = await openIdb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const res = req.result;
        if (res instanceof Uint8Array) resolve(res);
        else if (res instanceof ArrayBuffer) resolve(new Uint8Array(res));
        else resolve(null);
      };
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function idbPut(key: string, bytes: Uint8Array): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes.slice().buffer, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Browser asset cache:
 * - Primary: Cache API (zero base64 overhead, clean HTTP semantics)
 * - Fallback: IndexedDB (when Cache API is unavailable, e.g., non-SW quirks)
 * - Final fallback: in-memory Map (never crashes on QuotaExceededError or Incognito)
 */
export class AssetStore {
  private readonly memory = new Map<string, Uint8Array>();
  private readonly cachedSizes = new Map<string, number>();
  public backend: StorageBackend = 'none';
  public cachedBytes = 0;

  private recordCachedSize(key: string, size: number): void {
    this.cachedSizes.set(key, size);
    let total = 0;
    for (const s of this.cachedSizes.values()) total += s;
    this.cachedBytes = total;
  }

  async get(key: string, expectedSha256?: string): Promise<Uint8Array | null> {
    if (this.memory.has(key)) {
      this.backend = 'memory';
      this.recordCachedSize(key, this.memory.get(key)!.byteLength);
      return this.memory.get(key)!;
    }

    if (hasCacheApi()) {
      try {
        const cache = await globalThis.caches.open(CACHE_NAME);
        const hit = await cache.match(key);
        if (hit) {
          const bytes = new Uint8Array(await hit.arrayBuffer());
          if (!expectedSha256 || (await sha256Hex(bytes)) === expectedSha256) {
            this.backend = 'cache-api';
            this.recordCachedSize(key, bytes.byteLength);
            return bytes;
          }
          await cache.delete(key);
        }
      } catch {
        // Fall through to IndexedDB
      }
    }

    if (hasIndexedDb()) {
      try {
        const bytes = await idbGet(key);
        if (bytes) {
          if (!expectedSha256 || (await sha256Hex(bytes)) === expectedSha256) {
            this.backend = 'indexeddb';
            this.recordCachedSize(key, bytes.byteLength);
            return bytes;
          }
        }
      } catch {
        // Fall through to null
      }
    }

    return null;
  }

  async put(key: string, bytes: Uint8Array): Promise<StorageBackend> {
    this.memory.set(key, bytes);
    this.recordCachedSize(key, bytes.byteLength);

    if (hasCacheApi()) {
      try {
        const cache = await globalThis.caches.open(CACHE_NAME);
        const resp = new Response(bytes.slice().buffer as ArrayBuffer, {
          headers: { 'content-type': 'application/octet-stream' }
        });
        await cache.put(key, resp);
        this.backend = 'cache-api';
        return 'cache-api';
      } catch {
        // QuotaExceededError or opaque origin -> try IndexedDB
      }
    }

    if (hasIndexedDb()) {
      try {
        await idbPut(key, bytes);
        this.backend = 'indexeddb';
        return 'indexeddb';
      } catch {
        // Keep in-memory only
      }
    }

    this.backend = 'memory';
    return 'memory';
  }

  async clear(): Promise<void> {
    this.memory.clear();
    this.cachedSizes.clear();
    this.cachedBytes = 0;
    if (hasCacheApi()) {
      try {
        await globalThis.caches.delete(CACHE_NAME);
      } catch {
        // Ignore
      }
    }
    if (hasIndexedDb()) {
      try {
        const db = await openIdb();
        await new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        db.close();
      } catch {
        // Ignore
      }
    }
    this.backend = 'none';
  }

  async fetchBinary(
    url: string,
    options: {
      expectedSha256?: string;
      onProgress?: (loaded: number, total: number) => void;
      signal?: AbortSignal;
    } = {}
  ): Promise<StoredAsset> {
    const cacheKey = options.expectedSha256 ? `https://webrag.local/${options.expectedSha256}` : url;
    const cached = await this.get(cacheKey, options.expectedSha256);
    if (cached) return { bytes: cached, fromCache: true, backend: this.backend };

    const resp = await fetch(url, { signal: options.signal });
    if (!resp.ok) throw new Error(`Failed to fetch ${url}: HTTP ${resp.status}`);

    // Guard against SPA hosting rewrites (e.g., returning index.html with 200 OK).
    // Some static hosts mislabel custom binary extensions (e.g. .wrm) as text/html on br-encoded GETs,
    // so check the actual payload prefix rather than blindly trusting Content-Type alone.
    const contentType = resp.headers.get('content-type') ?? '';

    const total = Number(resp.headers.get('content-length') ?? 0);
    let bytes: Uint8Array;
    if (resp.body && options.onProgress) {
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        options.onProgress(loaded, total);
      }
      bytes = new Uint8Array(loaded);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
    } else {
      bytes = new Uint8Array(await resp.arrayBuffer());
      options.onProgress?.(bytes.byteLength, bytes.byteLength);
    }

    const headText = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
    if (headText.startsWith('<!doctype html') || headText.startsWith('<html')) {
      throw new Error(
        `Expected binary asset at ${url}, but received HTML payload (Content-Type: ${contentType || 'unknown'}). Check static hosting rewrite rules.`
      );
    }

    if (options.expectedSha256) {
      const actual = await sha256Hex(bytes);
      if (actual !== options.expectedSha256) {
        throw new Error(`Integrity mismatch for ${url}: expected ${options.expectedSha256}, got ${actual}`);
      }
    }

    // Request persistence opportunistically (safe no-op if unsupported)
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {});
    }

    const backend = await this.put(cacheKey, bytes);
    return { bytes, fromCache: false, backend };
  }
}
