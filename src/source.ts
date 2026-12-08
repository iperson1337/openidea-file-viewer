import { tr } from "./i18n";
/** Файл, который читается кусками: открытый в IDE или извлечённый из архива. */
export interface Source {
  readonly name: string;
  readonly size: number;
  /** Может вернуть меньше `length` только в конце файла. */
  read(offset: number, length: number): Promise<Uint8Array<ArrayBuffer>>;
}

interface Bridge {
  document: {
    get(): Promise<{ name: string }>;
    size(): Promise<number>;
    readRange(offset: number, length: number): Promise<Uint8Array<ArrayBuffer>>;
  };
  saveFile(options: { name: string; data: string | Uint8Array | Blob }): Promise<string | null>;
}

const bridge = (): Bridge => (window as unknown as { openidea: Bridge }).openidea;

/** Предел IDE на один вызов readRange. */
export const CHUNK = 1024 * 1024;
const PARALLEL = 4;

export async function openHostFile(): Promise<Source> {
  const doc = bridge().document;
  const [{ name }, size] = await Promise.all([doc.get(), doc.size()]);
  return {
    name,
    size,
    async read(offset, length) {
      const want = Math.max(0, Math.min(length, size - offset));
      if (want <= CHUNK) return want ? doc.readRange(offset, want) : new Uint8Array(0);
      return readInto(want, (at, len) => doc.readRange(offset + at, len));
    },
  };
}

export function memorySource(name: string, bytes: Uint8Array<ArrayBuffer>): Source {
  return { name, size: bytes.length, read: async (offset, length) => bytes.slice(offset, offset + length) };
}

async function readInto(
  size: number,
  read: (offset: number, length: number) => Promise<Uint8Array>,
  signal?: AbortSignal,
  onProgress?: (loaded: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  let next = 0;
  let loaded = 0;
  const worker = async () => {
    while (next < size) {
      const at = next;
      next += CHUNK;
      const len = Math.min(CHUNK, size - at);
      const part = await read(at, len);
      signal?.throwIfAborted();
      if (part.length !== len) throw new Error(tr("Файл изменился во время чтения. Нажмите «Обновить».", "The file changed while it was being read. Click Reload."));
      out.set(part, at);
      loaded += len;
      onProgress?.(loaded);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return out;
}

export const readAll = (src: Source, signal?: AbortSignal, onProgress?: (loaded: number) => void) =>
  readInto(src.size, (at, len) => src.read(at, len), signal, onProgress);

export const saveFile = (name: string, data: string | Uint8Array | Blob) => bridge().saveFile({ name, data });
