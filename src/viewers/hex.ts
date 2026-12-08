import { tr } from "../i18n";
import { CHUNK } from "../source";
import { errorText, formatSize, h } from "../ui";
import type { Viewer } from "../viewer";
import { VScroll } from "../vscroll";

const PAGE = 65_536;
const MAX_PAGES = 64;
const hex2 = (v: number) => v.toString(16).padStart(2, "0").toUpperCase();
const printable = (v: number) => (v >= 32 && v < 127 ? String.fromCharCode(v) : "·");

/** «DE AD BE EF» — байты, всё остальное (и текст в кавычках) — UTF-8. */
function parsePattern(q: string): Uint8Array {
  const compact = q.replace(/\s+/g, "");
  if (/^([0-9a-f]{2})+$/i.test(compact)) return Uint8Array.from(compact.match(/../g)!, (b) => parseInt(b, 16));
  return new TextEncoder().encode(q.replace(/^"(.*)"$/s, "$1"));
}

function indexOf(data: Uint8Array, needle: Uint8Array): number {
  for (let at = data.indexOf(needle[0]!); at >= 0; at = data.indexOf(needle[0]!, at + 1)) {
    if (at + needle.length > data.length) return -1;
    let i = 1;
    while (i < needle.length && data[at + i] === needle[i]) i++;
    if (i === needle.length) return at;
  }
  return -1;
}

const hex: Viewer = async ({ src, root, signal, status }) => {
  const pages = new Map<number, Uint8Array>();
  const pending = new Set<number>();
  let selected = 0;
  let length = 1;
  let little = true;

  const page = (n: number): Uint8Array | undefined => {
    const hit = pages.get(n);
    if (hit || pending.has(n)) return hit;
    pending.add(n);
    src.read(n * PAGE, PAGE).then(
      (b) => {
        pending.delete(n);
        pages.set(n, b);
        if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!);
        if (!signal.aborted) scroll.redraw();
      },
      (e) => status(errorText(e)),
    );
    return undefined;
  };

  const scroll = new VScroll(
    20,
    0,
    (top, count) => {
      const rows: HTMLElement[] = [];
      const first = Math.floor(top);
      for (let r = first; r < first + count + 1 && r * 16 < src.size; r++) {
        const at = r * 16;
        const bytes = page(Math.floor(at / PAGE))?.subarray(at % PAGE, (at % PAGE) + 16);
        const ascii = h("span", { className: "asc" });
        const row = h(
          "div",
          { className: "hexrow", style: `transform:translateY(${(r - top) * 20}px)` },
          h("span", { className: "off", textContent: at.toString(16).padStart(8, "0").toUpperCase() }),
        );
        for (let i = 0; i < 16; i++) {
          const v = bytes?.[i];
          const on = at + i >= selected && at + i < selected + length ? " sel" : "";
          const make = (text: string, cls: string) => {
            const el = h("i", { textContent: text, className: cls + on });
            if (v !== undefined) el.dataset.at = String(at + i);
            return el;
          };
          row.append(make(v === undefined ? "  " : hex2(v), (i === 8 ? "gap" : "") + (v === 0 ? " zero" : "")));
          ascii.append(make(v === undefined ? " " : printable(v), ""));
        }
        row.append(ascii);
        rows.push(row);
      }
      scroll.pane.replaceChildren(...rows);
    },
    signal,
  );

  const info = h("div");
  const inspect = async () => {
    const at = selected;
    const b = await src.read(at, 16);
    if (signal.aborted || at !== selected) return;
    const d = new DataView(b.buffer, b.byteOffset, b.length);
    const num = (size: number, f: () => unknown) => (b.length < size ? "—" : String(f()));
    const rows: [string, string][] = [
      [tr("смещение", "offset"), `${at} (0x${at.toString(16).toUpperCase()})`],
      ["int8", num(1, () => d.getInt8(0))],
      ["uint8", num(1, () => d.getUint8(0))],
      ["int16", num(2, () => d.getInt16(0, little))],
      ["uint16", num(2, () => d.getUint16(0, little))],
      ["int32", num(4, () => d.getInt32(0, little))],
      ["uint32", num(4, () => d.getUint32(0, little))],
      ["int64", num(8, () => d.getBigInt64(0, little))],
      ["uint64", num(8, () => d.getBigUint64(0, little))],
      ["float32", num(4, () => d.getFloat32(0, little))],
      ["float64", num(8, () => d.getFloat64(0, little))],
      ["utf-8", JSON.stringify(new TextDecoder().decode(b))],
    ];
    info.replaceChildren(
      ...rows.map(([k, v]) => h("div", {}, h("span", { textContent: k }), h("b", { textContent: v }))),
    );
  };
  const select = (at: number, len = 1) => {
    selected = Math.max(0, Math.min(at, src.size - 1));
    length = len;
    scroll.redraw();
    void inspect();
  };

  scroll.el.addEventListener("mousedown", (e) => {
    const at = (e.target as HTMLElement).dataset.at;
    if (at) select(+at);
  });
  const jump = h("input", {
    placeholder: tr("Смещение: 1024 или 0x400", "Offset: 1024 or 0x400"),
    onkeydown: (e) => {
      if (e.key !== "Enter") return;
      const n = Number(jump.value.trim());
      if (!jump.value.trim() || !Number.isSafeInteger(n) || n < 0 || n >= src.size) return status(tr("Нет такого смещения.", "No such offset."));
      select(n);
      scroll.scrollTo(Math.floor(n / 16) - 3);
    },
  });

  let search = 0;
  const find = async () => {
    const needle = parsePattern(query.value);
    if (!needle.length) return;
    const id = ++search;
    const step = CHUNK - needle.length + 1;
    if (step < 1) return;
    for (let at = selected + 1; at < src.size; at += step) {
      const chunk = await src.read(at, CHUNK);
      if (signal.aborted || id !== search) return;
      const found = indexOf(chunk, needle);
      if (found >= 0) {
        select(at + found, needle.length);
        scroll.scrollTo(Math.floor((at + found) / 16) - 3);
        return status(tr(`Найдено: 0x${(at + found).toString(16).toUpperCase()}`, `Found: 0x${(at + found).toString(16).toUpperCase()}`));
      }
      status(tr(`Поиск… ${Math.floor((at / src.size) * 100)}%`, `Searching… ${Math.floor((at / src.size) * 100)}%`));
    }
    status(tr("Дальше не найдено.", "No more matches."));
  };
  const query = h("input", {
    placeholder: tr("Найти: DE AD BE EF или текст", "Find: DE AD BE EF or text"),
    title: tr("Текст, похожий на hex, возьмите в кавычки", "Put text that looks like hex in quotes"),
    onkeydown: (e) => {
      if (e.key === "Enter") find().catch((err) => status(errorText(err)));
    },
  });
  const endian = h("button", {
    textContent: "Little-endian",
    onclick: () => {
      little = !little;
      endian.textContent = little ? "Little-endian" : "Big-endian";
      void inspect();
    },
  });
  root.append(
    h("div", { className: "bar" }, jump, query, endian),
    h("div", { className: "row" }, scroll.el, h("div", { className: "inspect" }, info)),
  );
  scroll.setSize(Math.ceil(src.size / 16), 0);
  status(formatSize(src.size));
  select(0);
};
export default hex;
