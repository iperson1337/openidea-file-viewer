import { tr } from "./i18n";
import type { Source } from "./source";

type Bytes = Uint8Array<ArrayBuffer>;

export interface Entry {
  path: string;
  size: number;
  packed?: number;
  modified?: string;
  data(): Promise<Bytes>;
}

export interface ZipEntry {
  path: string;
  size: number;
  packed: number;
  modified: string;
  method: number;
  encrypted: boolean;
  offset: number;
}

/** Распаковывает с пределом по факту: размеру из заголовка верить нельзя (zip-бомбы). */
async function decompress(bytes: Bytes, format: CompressionFormat, limit: number): Promise<Bytes> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void reader.cancel();
      throw new Error(tr("После распаковки файл слишком большой.", "The unpacked file is too large."));
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const gunzip = (bytes: Bytes, limit: number) => decompress(bytes, "gzip", limit);
export const inflate = (bytes: Bytes, limit: number) => decompress(bytes, "deflate", limit);

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u64 = (d: DataView, at: number) => Number(d.getBigUint64(at, true));

/** Имена без флага UTF-8: сначала пробуем UTF-8, затем cp866 — так пишет русская Windows. */
function decodeName(raw: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder().decode(raw);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return new TextDecoder("ibm866").decode(raw);
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Читает только оглавление в конце файла, поэтому большие архивы открываются сразу. */
export async function readZip(src: Source): Promise<ZipEntry[]> {
  const tailAt = Math.max(0, src.size - 65_557 - 20);
  const tail = await src.read(tailAt, src.size - tailAt);
  const t = view(tail);
  let end = tail.length - 22;
  while (end >= 0 && t.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(tr("Оглавление ZIP не найдено: архив обрезан или повреждён.", "ZIP directory not found: the archive is truncated or damaged."));
  let count = t.getUint16(end + 10, true);
  let size = t.getUint32(end + 12, true);
  let offset = t.getUint32(end + 16, true);
  let endAt = tailAt + end;
  if (end >= 20 && t.getUint32(end - 20, true) === 0x07064b50) {
    const at = u64(t, end - 20 + 8);
    const z = view(await src.read(at, 56));
    if (z.byteLength < 56 || z.getUint32(0, true) !== 0x06064b50) throw new Error(tr("Повреждён заголовок ZIP64.", "The ZIP64 header is damaged."));
    count = u64(z, 32);
    size = u64(z, 40);
    offset = u64(z, 48);
    endAt = at;
  }
  // Перед архивом может лежать посторонний блок (самораспаковщик): смещения сдвинуты на его длину.
  const shift = Math.max(0, endAt - size - offset);
  const dir = await src.read(offset + shift, size);
  const d = view(dir);
  const out: ZipEntry[] = [];
  let p = 0;
  while (out.length < count && p + 46 <= dir.length && d.getUint32(p, true) === 0x02014b50) {
    const flags = d.getUint16(p + 8, true);
    const time = d.getUint16(p + 12, true);
    const date = d.getUint16(p + 14, true);
    const nameEnd = p + 46 + d.getUint16(p + 28, true);
    const extraEnd = nameEnd + d.getUint16(p + 30, true);
    const entry: ZipEntry = {
      path: decodeName(dir.subarray(p + 46, nameEnd), !!(flags & 0x800)).replaceAll("\\", "/"),
      method: d.getUint16(p + 10, true),
      encrypted: !!(flags & 1),
      packed: d.getUint32(p + 20, true),
      size: d.getUint32(p + 24, true),
      offset: d.getUint32(p + 42, true),
      modified: `${(date >> 9) + 1980}-${pad((date >> 5) & 15)}-${pad(date & 31)} ${pad(time >> 11)}:${pad((time >> 5) & 63)}`,
    };
    for (let x = nameEnd; x + 4 <= extraEnd; x += 4 + d.getUint16(x + 2, true)) {
      if (d.getUint16(x, true) !== 1) continue;
      let at = x + 4;
      for (const key of ["size", "packed", "offset"] as const)
        if (entry[key] === 0xffffffff) {
          entry[key] = u64(d, at);
          at += 8;
        }
      break;
    }
    entry.offset += shift;
    out.push(entry);
    p = extraEnd + d.getUint16(p + 32, true);
  }
  if (out.length < count) throw new Error(tr("Оглавление ZIP повреждено.", "The ZIP directory is damaged."));
  return out;
}

export async function inflateEntry(src: Source, e: ZipEntry, limit: number): Promise<Bytes> {
  if (e.encrypted) throw new Error(tr("файл зашифрован паролем.", "the file is password-protected."));
  if (e.method !== 0 && e.method !== 8) throw new Error(tr(`метод сжатия ${e.method} не поддерживается.`, `compression method ${e.method} is not supported.`));
  if (e.size > limit || e.packed > limit) throw new Error(tr("файл слишком большой для просмотра.", "the file is too large to view."));
  const local = view(await src.read(e.offset, 30));
  if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error(tr("запись архива повреждена.", "the archive entry is damaged."));
  const start = e.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const raw = await src.read(start, e.packed);
  return e.method ? decompress(raw, "deflate-raw", limit) : raw;
}

export async function readTar(src: Source, signal: AbortSignal): Promise<Entry[]> {
  const out: Entry[] = [];
  const text = (b: Uint8Array) => new TextDecoder().decode(b).replace(/\0.*$/s, "");
  let longName = "";
  for (let at = 0; at + 512 <= src.size; ) {
    const b = await src.read(at, 512);
    signal.throwIfAborted();
    if (!b[0]) break;
    const sum = b.reduce((n, v, i) => n + (i >= 148 && i < 156 ? 32 : v), 0);
    if (sum !== parseInt(text(b.subarray(148, 156)).trim(), 8)) throw new Error(tr("Это не TAR, или архив повреждён.", "Not a TAR file, or the archive is damaged."));
    const rawSize = b.subarray(124, 136);
    // Размер больше 8 ГБ GNU tar пишет двоичным числом.
    const size =
      rawSize[0]! & 0x80 ? rawSize.subarray(1).reduce((n, v) => n * 256 + v, 0) : parseInt(text(rawSize).trim() || "0", 8);
    const type = String.fromCharCode(b[156]!);
    const start = at + 512;
    at = start + Math.ceil(size / 512) * 512;
    if (type === "L") longName = text(await src.read(start, size));
    else if (type === "x") longName = paxPath(await src.read(start, size)) ?? longName;
    else if (type !== "g" && type !== "K") {
      const prefix = text(b.subarray(257, 263)) === "ustar" ? text(b.subarray(345, 500)) : "";
      const path = longName || (prefix ? `${prefix}/` : "") + text(b.subarray(0, 100));
      longName = "";
      if (type === "0" || type === "\0" || type === "7") {
        const mtime = parseInt(text(b.subarray(136, 148)).trim() || "0", 8);
        out.push({
          path,
          size,
          modified: new Date(mtime * 1000).toISOString().slice(0, 16).replace("T", " "),
          data: () => src.read(start, size),
        });
      }
    }
  }
  return out;
}

/** Записи pax: «<длина в байтах> ключ=значение\n». */
function paxPath(b: Uint8Array): string | undefined {
  for (let at = 0; at < b.length; ) {
    const space = b.indexOf(32, at);
    const length = parseInt(new TextDecoder().decode(b.subarray(at, space)), 10);
    if (space < 0 || !(length > 0)) return undefined;
    const record = new TextDecoder().decode(b.subarray(space + 1, at + length - 1));
    if (record.startsWith("path=")) return record.slice(5);
    at += length;
  }
  return undefined;
}
