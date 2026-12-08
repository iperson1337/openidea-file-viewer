import { russian, tr } from "../i18n";
import * as XLSX from "xlsx";
import * as codepages from "xlsx/dist/cpexcel.full.mjs";
import { Grid } from "../grid";
import { saveFile } from "../source";
import { formatInt, formatSize, h, toCsv } from "../ui";
import { MB, type Viewer } from "../viewer";

// Старые .xls хранят кириллицу в cp1251.
XLSX.set_cptable(codepages);

/** Встроенные форматы 14 и 22 — «дата в формате системы»; библиотека понимает их по-американски. */
const SYSTEM_DATES: Record<string, string> = russian
  ? { "m/d/yy": "dd.mm.yyyy", "m/d/yy h:mm": "dd.mm.yyyy hh:mm" }
  : { "m/d/yy": "yyyy-mm-dd", "m/d/yy h:mm": "yyyy-mm-dd hh:mm" };

/** Как в Excel, но длинные целые в формате «Общий» (штрихкоды) — без 4,87E+12. */
function display(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.t === "z") return "";
  if (cell.t === "n" && (!cell.z || cell.z === "General"))
    // 15 значащих цифр, как в Excel: 0.1+0.2 — это 0.3.
    return String(Number((cell.v as number).toPrecision(15)));
  if (cell.t === "s") return String(cell.v);
  if (cell.t !== "n") return XLSX.utils.format_cell(cell);
  // Точки в «dd.mm.yyyy» библиотека без экранирования не понимает и показывает число вместо даты.
  const z = (SYSTEM_DATES[String(cell.z)] ?? String(cell.z)).replace(/(?<=[dmy])\.(?=[dmy])/gi, "\\.");
  return XLSX.utils.format_cell({ ...cell, z });
}

const sheet: Viewer = async (ctx) => {
  const { root, signal, src } = ctx;
  const book = XLSX.read(await ctx.load(8 * MB, 150 * MB), {
    dense: true,
    cellText: false,
    cellNF: true,
    cellHTML: false,
  });
  let name = "";
  let data: (XLSX.CellObject | undefined)[][] = [];
  let columns = 0;

  const address = h("b", { style: "min-width:64px" });
  const value = h("textarea", { className: "value", readOnly: true, rows: 1 });
  const formula = h("span", { className: "muted name", style: "max-width:40%" });
  const grid = new Grid(signal, (text, r, c) => {
    const cell = data[r]?.[c];
    address.textContent = XLSX.utils.encode_cell({ r, c });
    value.value = text;
    formula.textContent = cell?.f ? `=${cell.f}` : "";
    formula.title = formula.textContent;
  });

  const show = (next: string) => {
    name = next;
    const ws = book.Sheets[name]!;
    data = (ws as { "!data"?: typeof data })["!data"] ?? [];
    columns = 0;
    for (const row of data) if (row && row.length > columns) columns = row.length;
    grid.setData({
      rows: data.length,
      columns: Array.from({ length: columns }, (_, c) => XLSX.utils.encode_col(c)),
      widths: ws["!cols"]?.map((c) => c?.wpx),
      cell: (r, c) => {
        const cell = data[r]?.[c];
        return cell ? { text: display(cell), kind: cell.t === "n" ? "num" : undefined } : null;
      },
      full: (r, c) => display(data[r]?.[c]),
    });
    for (const b of tabs.children) b.classList.toggle("on", (b as HTMLElement).dataset.name === name);
    ctx.status(tr(`${formatInt(data.length)} строк × ${formatInt(columns)} колонок · ${formatSize(src.size)}`, `${formatInt(data.length)} rows × ${formatInt(columns)} columns · ${formatSize(src.size)}`));
  };

  const find = () => {
    const q = query.value.toLowerCase();
    const total = data.length * columns;
    if (!q || !total) return;
    const start = grid.row * columns + grid.column;
    for (let i = 1; i <= total; i++) {
      const at = (start + i) % total;
      const r = Math.floor(at / columns);
      if (!data[r]?.length) {
        // Пустую строку пропускаем целиком.
        i += columns - 1 - (at % columns);
        continue;
      }
      const cell = data[r]![at % columns];
      if (!cell) continue;
      if (display(cell).toLowerCase().includes(q) || String(cell.v ?? "").toLowerCase().includes(q))
        return grid.select(r, at % columns);
    }
    ctx.status(tr(`«${query.value}» на листе не найдено.`, `“${query.value}” is not on this sheet.`));
  };
  const query = h("input", {
    placeholder: tr("Найти на листе (Enter — дальше)", "Find on sheet (Enter: next)"),
    onkeydown: (e) => {
      if (e.key === "Enter") find();
    },
  });
  const csv = h("button", {
    textContent: "CSV…",
    title: tr("Сохранить лист в CSV", "Save the sheet as CSV"),
    onclick: () => {
      const rows = Array.from(data, (row) => Array.from({ length: columns }, (_, c) => display(row?.[c])));
      void saveFile(`${src.name.replace(/\.\w+$/, "")} - ${name}.csv`, toCsv(rows));
    },
  });
  const hidden = (i: number) => !!book.Workbook?.Sheets?.[i]?.Hidden;
  const tabs = h(
    "div",
    { className: "tabs" },
    ...book.SheetNames.map((n, i) => {
      const b = h("button", { textContent: hidden(i) ? tr(`${n} (скрыт)`, `${n} (hidden)`) : n, onclick: () => show(n) });
      b.dataset.name = n;
      return b;
    }),
  );
  root.append(h("div", { className: "bar" }, address, value, formula, query, csv), grid.el, tabs);
  const first = book.SheetNames.find((_, i) => !hidden(i)) ?? book.SheetNames[0];
  if (first === undefined) throw new Error(tr("В книге нет листов.", "The workbook has no sheets."));
  show(first);
};
export default sheet;
