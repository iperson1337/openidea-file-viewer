import { copyText, h } from "./ui";
import { VScroll } from "./vscroll";

const ROW = 22;

export interface GridCell {
  text: string;
  kind?: "num" | "null";
}

export interface GridData {
  rows: number;
  columns: string[];
  /** Ширина колонки из файла, если известна. */
  widths?: (number | undefined)[];
  cell(row: number, column: number): GridCell | null;
  /** Полное значение для строки над таблицей и копирования. */
  full(row: number, column: number): string;
}

/** Таблица, которая рисует только видимые ячейки. ⌘C копирует значение выбранной. */
export class Grid {
  private data: GridData | null = null;
  private lefts: number[] = [0];
  private gutter = 50;
  private scroll: VScroll;
  row = 0;
  column = 0;

  constructor(
    signal: AbortSignal,
    private readonly onSelect: (text: string, row: number, column: number) => void,
  ) {
    this.scroll = new VScroll(ROW, ROW, (...a) => this.draw(...a), signal);
    const el = this.scroll.el;
    el.addEventListener("mousedown", (e) => {
      const { r, c } = (e.target as HTMLElement).dataset;
      if (r !== undefined && c !== undefined) this.select(+r, +c);
    });
    el.addEventListener(
      "keydown",
      (e) => {
        const d = this.data;
        if (!d) return;
        if ((e.metaKey || e.ctrlKey) && e.code === "KeyC") {
          e.preventDefault();
          if (d.rows) copyText(d.full(this.row, this.column));
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        if (!step) return;
        e.preventDefault();
        this.select(this.row + step[0]!, this.column + step[1]!);
      },
      true,
    );
  }

  get el() {
    return this.scroll.el;
  }

  setData(data: GridData) {
    this.data = data;
    this.row = this.column = 0;
    this.gutter = Math.max(40, String(data.rows).length * 8 + 14);
    this.lefts = [0];
    const sample = Math.min(50, data.rows);
    for (let c = 0; c < data.columns.length; c++) {
      let chars = data.columns[c]!.length;
      // Подгонка по содержимому — только для обозримого числа колонок.
      if (c < 300) for (let r = 0; r < sample; r++) chars = Math.max(chars, data.cell(r, c)?.text.length ?? 0);
      const auto = chars * 8.5 + 18;
      const known = data.widths?.[c];
      // Узкую колонку из файла расширяем, чтобы штрихкод был виден целиком.
      const w = known ? Math.max(known, Math.min(auto, 140)) : auto;
      this.lefts.push(this.lefts[c]! + Math.round(Math.max(48, Math.min(w, 380))));
    }
    this.scroll.setSize(data.rows, this.gutter + this.lefts.at(-1)!);
    if (data.rows && data.columns.length) this.select(0, 0);
    else this.onSelect("", 0, 0);
  }

  select(row: number, column: number) {
    const d = this.data;
    if (!d?.rows || !d.columns.length) return;
    this.row = Math.max(0, Math.min(row, d.rows - 1));
    this.column = Math.max(0, Math.min(column, d.columns.length - 1));
    this.scroll.reveal(this.row);
    const el = this.scroll.el;
    const left = this.lefts[this.column]!;
    const right = this.lefts[this.column + 1]!;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (right + this.gutter > el.scrollLeft + el.clientWidth)
      el.scrollLeft = Math.min(left, right + this.gutter - el.clientWidth);
    this.scroll.redraw();
    this.onSelect(d.full(this.row, this.column), this.row, this.column);
  }

  private draw(top: number, count: number, left: number, width: number) {
    const d = this.data;
    if (!d) return;
    const out: HTMLElement[] = [];
    const put = (cls: string, text: string, x: number, y: number, w: number) => {
      const el = h("div", {
        className: `cell ${cls}`,
        textContent: text,
        style: `transform:translate(${x}px,${y}px);width:${w}px`,
      });
      out.push(el);
      return el;
    };
    let from = 0;
    let to = this.lefts.length - 1;
    while (from < to) {
      const mid = (from + to) >> 1;
      if (this.lefts[mid + 1]! <= left) from = mid + 1;
      else to = mid;
    }
    const first = Math.floor(top);
    const last = Math.min(d.rows, first + count + 1);
    for (let c = from; c < d.columns.length && this.lefts[c]! < left + width; c++) {
      const x = this.gutter + this.lefts[c]! - left;
      const w = this.lefts[c + 1]! - this.lefts[c]!;
      put("head", d.columns[c]!, x, 0, w).title = d.columns[c]!;
      for (let r = first; r < last; r++) {
        const cell = d.cell(r, c);
        const selected = r === this.row && c === this.column;
        // Перевод строки показываем знаком, иначе ячейка обрывается на первой строке.
        const el = put(
          `${cell?.kind ?? ""} ${selected ? "sel" : ""}`,
          (cell?.text ?? "").slice(0, 500).replace(/\r?\n/g, "⏎"),
          x,
          ROW + (r - top) * ROW,
          w,
        );
        el.dataset.r = String(r);
        el.dataset.c = String(c);
      }
    }
    for (let r = first; r < last; r++) put("head num", String(r + 1), 0, ROW + (r - top) * ROW, this.gutter);
    put("head corner", "", 0, 0, this.gutter);
    this.scroll.pane.replaceChildren(...out);
  }
}
