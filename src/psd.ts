import { tr } from "./i18n";
export interface PsdImage {
  width: number;
  height: number;
  depth: number;
  mode: string;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Сверху вниз, как в Photoshop. */
  layers: { name: string; hidden: boolean; group: boolean; depth: number }[];
}

const MODES: Record<number, [string, number]> = { 1: ["Gray", 1], 2: ["Indexed", 1], 3: ["RGB", 3], 4: ["CMYK", 4], 8: ["Duotone", 1] };

/** Читает сведённое изображение, которое Photoshop сохраняет в конце файла, и список слоёв. */
export function parsePsd(b: Uint8Array<ArrayBuffer>): PsdImage {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  const psb = d.getUint16(4) === 2;
  const channels = d.getUint16(12);
  const height = d.getUint32(14);
  const width = d.getUint32(18);
  const depth = d.getUint16(22);
  const known = MODES[d.getUint16(24)];
  if (!known || (depth !== 8 && depth !== 16)) throw new Error(tr("Этот цветовой режим или глубина цвета не поддерживаются.", "This colour mode or bit depth is not supported."));
  const [mode, used] = known;
  const area = width * height;
  if (area > 100_000_000) throw new Error(tr(`Изображение слишком большое: ${width}×${height}.`, `The image is too large: ${width}×${height}.`));
  if (channels < used) throw new Error(tr("Файл повреждён.", "The file is damaged."));

  const palette = b.subarray(30, 30 + d.getUint32(26));
  let at = 30 + palette.length;
  at += 4 + d.getUint32(at);
  const long = (p: number) => (psb ? Number(d.getBigUint64(p)) : d.getUint32(p));
  const word = psb ? 8 : 4;
  const layersAt = at + word;
  at = layersAt + long(at);
  let layers: PsdImage["layers"] = [];
  try {
    if (at > layersAt + word && long(layersAt)) layers = readLayers(b, d, layersAt + word, psb);
  } catch {
    // Список слоёв вспомогательный: без него картинка всё равно видна.
  }

  const compression = d.getUint16(at);
  at += 2;
  if (compression > 1) throw new Error(tr("Сжатие ZIP в сведённом изображении не поддерживается.", "ZIP compression of the merged image is not supported."));
  const bytes = depth / 8;
  const line = width * bytes;
  const planes: Uint8Array[] = [];
  let counts = at;
  if (compression) at += channels * height * (psb ? 4 : 2);
  for (let c = 0; c < used; c++) {
    if (!compression) {
      planes.push(b.subarray(at, (at += line * height)));
      continue;
    }
    const plane = new Uint8Array(line * height);
    for (let y = 0; y < height; y++) {
      const end = at + (psb ? d.getUint32(counts) : d.getUint16(counts));
      counts += psb ? 4 : 2;
      unpackBits(b.subarray(at, end), plane.subarray(y * line, (y + 1) * line));
      at = end;
    }
    planes.push(plane);
  }

  const pixels = new Uint8ClampedArray(area * 4);
  // В 16-битном канале хватает старшего байта.
  const v = (c: number, i: number) => planes[c]![i * bytes]!;
  for (let i = 0, o = 0; i < area; i++, o += 4) {
    if (mode === "RGB") for (let c = 0; c < 3; c++) pixels[o + c] = v(c, i);
    else if (mode === "CMYK") for (let c = 0; c < 3; c++) pixels[o + c] = (v(c, i) * v(3, i)) / 255;
    else if (mode === "Indexed") for (let c = 0; c < 3; c++) pixels[o + c] = palette[c * 256 + v(0, i)]!;
    else pixels[o] = pixels[o + 1] = pixels[o + 2] = v(0, i);
    pixels[o + 3] = 255;
  }
  return { width, height, depth, mode, pixels, layers };
}

function unpackBits(src: Uint8Array, out: Uint8Array) {
  for (let i = 0, o = 0; i < src.length && o < out.length; ) {
    const n = src[i++]!;
    if (n < 128) {
      out.set(src.subarray(i, Math.min(i + n + 1, i + out.length - o)), o);
      i += n + 1;
      o += n + 1;
    } else if (n > 128) {
      out.fill(src[i++]!, o, o + 257 - n);
      o += 257 - n;
    }
  }
}

/** Блоки, у которых в PSB длина 8 байт. */
const LONG = new Set(["LMsk", "Lr16", "Lr32", "Layr", "Mt16", "Mt32", "Mtrn", "Alph", "FMsk", "lnk2", "FEid", "FXid", "PxSD"]);

function readLayers(b: Uint8Array, d: DataView, at: number, psb: boolean): PsdImage["layers"] {
  const ascii = (p: number, n: number) => String.fromCharCode(...b.subarray(p, p + n));
  const found: { name: string; hidden: boolean; section: number }[] = [];
  const count = Math.abs(d.getInt16(at));
  at += 2;
  for (let i = 0; i < count; i++) {
    at += 18 + d.getUint16(at + 16) * (psb ? 10 : 6);
    if (ascii(at, 4) !== "8BIM") throw new Error("layer");
    const hidden = !!(b[at + 10]! & 2);
    const end = at + 16 + d.getUint32(at + 12);
    let p = at + 16;
    p += 4 + d.getUint32(p);
    p += 4 + d.getUint32(p);
    const len = b[p]!;
    let name = new TextDecoder("windows-1251").decode(b.subarray(p + 1, p + 1 + len));
    p += Math.ceil((len + 1) / 4) * 4;
    let section = 0;
    while (p + 12 <= end) {
      const key = ascii(p + 4, 4);
      const long = psb && LONG.has(key);
      const size = long ? Number(d.getBigUint64(p + 8)) : d.getUint32(p + 8);
      p += long ? 16 : 12;
      if (key === "luni")
        name = new TextDecoder("utf-16be").decode(b.slice(p + 4, p + 4 + d.getUint32(p) * 2)).replace(/\0+$/, "");
      if (key === "lsct") section = d.getUint32(p);
      p += size + (size % 2);
    }
    found.push({ name, hidden, section });
    at = end;
  }
  // В файле слои идут снизу вверх; 1 и 2 — начало группы, 3 — её служебный конец.
  let depth = 0;
  const out: PsdImage["layers"] = [];
  for (const { name, hidden, section } of found.reverse()) {
    if (section === 3) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const group = section === 1 || section === 2;
    out.push({ name, hidden, group, depth });
    if (group) depth++;
  }
  return out;
}
