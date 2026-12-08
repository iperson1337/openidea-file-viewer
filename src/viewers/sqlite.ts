import { tr } from "../i18n";
import initSqlJs from "sql.js";
import { Grid, type GridCell } from "../grid";
import { saveFile } from "../source";
import { errorText, formatInt, formatSize, h, toCsv } from "../ui";
import { MB, type Viewer } from "../viewer";

type Value = string | number | bigint | Uint8Array | null;

const PAGE = 200;
const MAX_QUERY_ROWS = 10_000;
const MAX_QUERY_MS = 5_000;
const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

function show(v: Value | undefined): GridCell {
  if (v === null || v === undefined) return { text: "NULL", kind: "null" };
  if (v instanceof Uint8Array) return { text: `BLOB ${formatSize(v.length)}`, kind: "null" };
  return { text: String(v), kind: typeof v === "string" ? undefined : "num" };
}
const full = (v: Value | undefined): string =>
  v instanceof Uint8Array
    ? `0x${Array.from(v.subarray(0, 4096), (b) => b.toString(16).padStart(2, "0")).join("")}${v.length > 4096 ? "…" : ""}`
    : v === null || v === undefined
      ? ""
      : String(v);

const sqlite: Viewer = async (ctx) => {
  const { root, signal } = ctx;
  const bytes = await ctx.load(100 * MB, 700 * MB);
  // База в режиме WAL не открывается из памяти: в копии переключаем её на обычный журнал.
  const wal = bytes[18] === 2;
  if (wal) bytes[18] = bytes[19] = 1;
  const SQL = await initSqlJs({ locateFile: () => new URL("./sql-wasm.wasm", document.baseURI).href });
  signal.throwIfAborted();
  const db = new SQL.Database(bytes);
  signal.addEventListener("abort", () => db.close());
  // Числа больше 2^53 (идентификаторы) без BigInt теряют последние цифры.
  const config = { useBigInt: true } as unknown as undefined;

  const select = (sql: string, maxRows = Infinity, maxMs = Infinity) => {
    const started = performance.now();
    let columns: string[] = [];
    const rows: Value[][] = [];
    let cut = false;
    // Несколько запросов подряд: показываем результат последнего, который вернул колонки.
    for (const st of db.iterateStatements(sql)) {
      const names = st.getColumnNames();
      if (names.length) {
        columns = names;
        rows.length = 0;
        cut = false;
      }
      while (st.step()) {
        if (rows.length >= maxRows || performance.now() - started > maxMs) {
          cut = true;
          break;
        }
        rows.push((st.get as (p: null, c: unknown) => Value[]).call(st, null, config));
      }
    }
    return { columns, rows, cut };
  };

  const objects = select(
    "SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY type, name",
  ).rows as [string, string, string | null][];

  const value = h("textarea", { className: "value", readOnly: true, rows: 1 });
  const grid = new Grid(signal, (text) => (value.value = text));
  let name = tr("запрос", "query");
  let exportRows: () => { columns: string[]; rows: Value[][] } = () => ({ columns: [], rows: [] });

  const openTable = (table: string) => {
    name = table;
    for (const b of side.children) b.classList.toggle("on", (b as HTMLElement).dataset.name === table);
    sql.value = `SELECT * FROM ${ident(table)} LIMIT 100`;
    try {
      const started = performance.now();
      const count = Number(select(`SELECT count(*) FROM ${ident(table)}`).rows[0]![0]);
      const { columns } = select(`SELECT * FROM ${ident(table)} LIMIT 0`);
      const pages = new Map<number, Value[][]>();
      const at = (r: number, c: number): Value | undefined => {
        const n = Math.floor(r / PAGE);
        let rows = pages.get(n);
        if (!rows) {
          rows = select(`SELECT * FROM ${ident(table)} LIMIT ${PAGE} OFFSET ${n * PAGE}`).rows;
          pages.set(n, rows);
          if (pages.size > 20) pages.delete(pages.keys().next().value!);
        }
        return rows[r % PAGE]?.[c];
      };
      exportRows = () => select(`SELECT * FROM ${ident(table)}`);
      grid.setData({ rows: count, columns, cell: (r, c) => show(at(r, c)), full: (r, c) => full(at(r, c)) });
      ctx.status(tr(`${table}: ${formatInt(count)} строк · ${Math.round(performance.now() - started)} мс`, `${table}: ${formatInt(count)} rows · ${Math.round(performance.now() - started)} ms`));
    } catch (e) {
      ctx.status(`${table}: ${errorText(e)}`);
    }
  };

  const run = () => {
    const started = performance.now();
    try {
      const result = select(sql.value, MAX_QUERY_ROWS, MAX_QUERY_MS);
      name = tr("запрос", "query");
      exportRows = () => result;
      grid.setData({
        rows: result.rows.length,
        columns: result.columns,
        cell: (r, c) => show(result.rows[r]![c]),
        full: (r, c) => full(result.rows[r]![c]),
      });
      ctx.status(
        tr(`${formatInt(result.rows.length)} строк${result.cut ? " (результат обрезан)" : ""} · ${Math.round(performance.now() - started)} мс`, `${formatInt(result.rows.length)} rows${result.cut ? " (truncated)" : ""} · ${Math.round(performance.now() - started)} ms`),
      );
    } catch (e) {
      ctx.status(tr(`Ошибка SQL: ${errorText(e)}`, `SQL error: ${errorText(e)}`));
    }
  };
  const sql = h("textarea", {
    className: "sql",
    spellcheck: false,
    onkeydown: (e) => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      run();
    },
  });
  const side = h(
    "div",
    { className: "side" },
    ...objects.map(([n, type, ddl]) => {
      const b = h("button", { textContent: type === "view" ? `${n} (view)` : n, title: ddl ?? "", onclick: () => openTable(n) });
      b.dataset.name = n;
      return b;
    }),
  );
  if (wal)
    root.append(
      h("div", {
        className: "notice",
        textContent: tr("База в режиме WAL: изменения, которые ещё лежат в файле -wal, здесь не видны.", "The database is in WAL mode: changes still in the -wal file are not shown."),
      }),
    );
  root.append(
    h(
      "div",
      { className: "row" },
      side,
      h(
        "div",
        { className: "view" },
        h("div", { className: "bar" }, sql),
        h(
          "div",
          { className: "bar" },
          h("button", { textContent: tr("Выполнить ⌘↵", "Run ⌘/Ctrl+↵"), title: tr("Запрос идёт по копии в памяти, файл не меняется", "Runs on an in-memory copy; the file is not changed"), onclick: run }),
          value,
          h("button", {
            textContent: "CSV…",
            onclick: () => {
              const { columns, rows } = exportRows();
              void saveFile(`${name}.csv`, toCsv([columns, ...rows.map((r) => r.map(full))]));
            },
          }),
        ),
        grid.el,
      ),
    ),
  );
  if (objects[0]) openTable(objects[0][0]);
  else ctx.status(tr("В базе нет таблиц.", "The database has no tables."));
};
export default sqlite;
