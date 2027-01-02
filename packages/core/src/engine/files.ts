import type { CatalogFile } from '../catalog.js';

const cacheName = 'speech-cascade-models';
/** Give up when no data arrives for this long. */
const stallMs = 30_000;

/** The Cache API is missing on insecure pages and can be blocked. Models then load every time. */
async function openCache(): Promise<Cache | undefined> {
  try {
    return await caches.open(cacheName);
  } catch {
    return undefined;
  }
}

/** Only files that passed their hash check are stored, so the hash is part of the key. */
const cacheKey = (file: CatalogFile): string =>
  `${file.url}${file.url.includes('?') ? '&' : '?'}sha256=${file.sha256}`;

export async function areCached(files: readonly CatalogFile[]): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  const found = await Promise.all(files.map((file) => cache.match(cacheKey(file))));
  return found.every(Boolean);
}

/** Returns every file's content, downloading what is missing. Refuses a file that was changed. */
export async function getFiles(
  files: readonly CatalogFile[],
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Map<CatalogFile, ArrayBuffer>> {
  const cache = await openCache();
  const contents = new Map<CatalogFile, ArrayBuffer>();
  const missing: CatalogFile[] = [];
  for (const file of files) {
    const stored = await cache?.match(cacheKey(file));
    if (stored) contents.set(file, await stored.arrayBuffer());
    else missing.push(file);
  }
  const total = missing.reduce((sum, file) => sum + file.bytes, 0);
  let received = 0;
  await Promise.all(
    missing.map(async (file) => {
      const content = await download(
        file,
        (bytes) => {
          received += bytes;
          onProgress(Math.min(1, received / total));
        },
        signal,
      );
      contents.set(file, content);
      try {
        await cache?.put(cacheKey(file), new Response(content));
      } catch {
        // Not enough storage. The model works now, and is downloaded again next time.
      }
    }),
  );
  return contents;
}

async function download(
  file: CatalogFile,
  onBytes: (count: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const abort = (): void => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = (): void => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new Error(`The download of ${file.url} stopped responding`)),
      stallMs,
    );
  };
  try {
    alive();
    const response = await fetch(file.url, { signal: controller.signal });
    if (!response.ok || !response.body) {
      throw new Error(`Could not download ${file.url} (HTTP ${response.status})`);
    }
    const content = new Uint8Array(file.bytes);
    const reader = response.body.getReader();
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      if (length + value.length > file.bytes) throw changed(file);
      content.set(value, length);
      length += value.length;
      onBytes(value.length);
    }
    if (length !== file.bytes || (await sha256(content)) !== file.sha256) throw changed(file);
    return content.buffer;
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

const changed = (file: CatalogFile): Error =>
  new Error(`${file.url} does not match the hash in the catalog`);

async function sha256(content: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
