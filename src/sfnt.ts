import { inflate } from "./archive";

export interface FontInfo {
  name: string;
  /** Коды символов, которые есть в шрифте. */
  codes: number[];
  axes: { tag: string; min: number; value: number; max: number }[];
}

/** Имя, набор символов и оси из ttf/otf/woff. Для woff2 (brotli) бросает ошибку. */
export async function parseFont(bytes: Uint8Array<ArrayBuffer>): Promise<FontInfo> {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const woff = d.getUint32(0) === 0x774f4646;
  if (d.getUint32(0) === 0x774f4632) throw new Error("woff2");
  const tag = (view: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

  const table = async (want: string): Promise<DataView | null> => {
    const count = d.getUint16(woff ? 12 : 4);
    for (let i = 0; i < count; i++) {
      const at = woff ? 44 + i * 20 : 12 + i * 16;
      if (tag(d, at) !== want) continue;
      const offset = d.getUint32(at + (woff ? 4 : 8));
      const stored = d.getUint32(at + (woff ? 8 : 12));
      const raw = bytes.slice(offset, offset + stored);
      const data = woff && stored < d.getUint32(at + 12) ? await inflate(raw, 64 << 20) : raw;
      return new DataView(data.buffer, data.byteOffset, data.length);
    }
    return null;
  };

  const cmap = await table("cmap");
  if (!cmap) throw new Error("cmap");
  const fvar = await table("fvar");
  const axes: FontInfo["axes"] = [];
  if (fvar)
    for (let i = 0; i < fvar.getUint16(8); i++) {
      const at = fvar.getUint16(4) + i * fvar.getUint16(10);
      const fixed = (o: number) => fvar.getInt32(at + o) / 65536;
      axes.push({ tag: tag(fvar, at), min: fixed(4), value: fixed(8), max: fixed(12) });
    }
  const names = await table("name");
  return { name: names ? fullName(names) : "", codes: readCmap(cmap), axes };
}

function fullName(t: DataView): string {
  const strings = t.getUint16(4);
  for (let i = 0; i < t.getUint16(2); i++) {
    const at = 6 + i * 12;
    // Windows, Unicode; запись 4 — полное имя.
    if (t.getUint16(at) !== 3 || t.getUint16(at + 6) !== 4) continue;
    const start = t.byteOffset + strings + t.getUint16(at + 10);
    return new TextDecoder("utf-16be").decode(new Uint8Array(t.buffer as ArrayBuffer, start, t.getUint16(at + 8)));
  }
  return "";
}

function readCmap(t: DataView): number[] {
  const codes = new Set<number>();
  for (let i = 0; i < t.getUint16(2); i++) {
    const platform = t.getUint16(4 + i * 8);
    const encoding = t.getUint16(6 + i * 8);
    // Только таблицы Unicode.
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    const at = t.getUint32(8 + i * 8);
    const format = t.getUint16(at);
    if (format === 12)
      for (let g = 0; g < t.getUint32(at + 12); g++) {
        const p = at + 16 + g * 12;
        const end = Math.min(t.getUint32(p + 4), 0x10ffff);
        for (let c = t.getUint32(p); c <= end; c++) if (t.getUint32(p + 8) + c - t.getUint32(p)) codes.add(c);
      }
    else if (format === 4) {
      const seg = t.getUint16(at + 6);
      for (let s = 0; s < seg; s += 2) {
        const end = t.getUint16(at + 14 + s);
        const start = t.getUint16(at + 16 + seg + s);
        const delta = t.getUint16(at + 16 + seg * 2 + s);
        const rangeAt = at + 16 + seg * 3 + s;
        const range = t.getUint16(rangeAt);
        for (let c = start; c <= end && c < 0xffff; c++) {
          const p = rangeAt + range + (c - start) * 2;
          const raw = range ? (p + 2 <= t.byteLength ? t.getUint16(p) : 0) : c;
          if ((range && !raw) || !((raw + delta) & 0xffff)) continue;
          codes.add(c);
        }
      }
    }
  }
  return [...codes].filter((c) => c > 32 && !(c >= 0xd800 && c < 0xe000)).sort((a, b) => a - b);
}
