import { tr } from "../i18n";
import { gunzip, readZip, inflateEntry, readTar, type Entry } from "../archive";
import { extension, startsWith } from "../kinds";
import { memorySource, saveFile } from "../source";
import { Grid } from "../grid";
import { errorText, formatInt, formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

const MAX_UNPACKED = 512 * MB;
const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

const archive: Viewer = async (ctx) => {
  const { src, root, signal } = ctx;
  const head = await src.read(0, 512);
  let entries: Entry[];
  if (startsWith(head, "\x1f\x8b")) {
    const bytes = await gunzip(await ctx.load(100 * MB, MAX_UNPACKED), MAX_UNPACKED);
    signal.throwIfAborted();
    const inner = memorySource(src.name.replace(/\.tgz$/i, ".tar").replace(/\.gz$/i, ""), bytes);
    const isTar = new TextDecoder().decode(bytes.subarray(257, 262)) === "ustar" || /\.tar$/i.test(inner.name);
    entries = isTar ? await readTar(inner, signal) : [{ path: baseName(inner.name), size: inner.size, data: async () => bytes }];
  } else if (extension(src.name) === "tar") entries = await readTar(src, signal);
  else
    entries = (await readZip(src)).map((e) => ({ ...e, data: () => inflateEntry(src, e, MAX_UNPACKED) }));
  signal.throwIfAborted();

  entries = entries.filter((e) => !e.path.endsWith("/")).sort((a, b) => (a.path < b.path ? -1 : 1));
  const total = entries.reduce((n, e) => n + e.size, 0);
  let shown = entries;
  let busy = false;
  const value = h("span", { className: "name grow muted" });
  const run = async (action: (e: Entry, bytes: Uint8Array<ArrayBuffer>) => unknown) => {
    const entry = shown[grid.row];
    if (!entry || busy) return;
    busy = true;
    ctx.status(tr(`Распаковка ${entry.path}…`, `Unpacking ${entry.path}…`));
    try {
      const bytes = await entry.data();
      if (signal.aborted) return;
      summary();
      await action(entry, bytes);
    } catch (e) {
      ctx.status(`${entry.path}: ${errorText(e)}`);
    } finally {
      busy = false;
    }
  };
  const open = () => run((e, bytes) => ctx.open(memorySource(baseName(e.path), bytes)));
  const grid = new Grid(signal, (text) => (value.textContent = text));
  const summary = () =>
    ctx.status(tr(`Файлов: ${formatInt(shown.length)} из ${formatInt(entries.length)} · распаковано ${formatSize(total)} · архив ${formatSize(src.size)}`, `Files: ${formatInt(shown.length)} of ${formatInt(entries.length)} · unpacked ${formatSize(total)} · archive ${formatSize(src.size)}`));
  const render = () => {
    grid.setData({
      rows: shown.length,
      columns: [tr("Путь", "Path"), tr("Размер", "Size"), tr("Сжато", "Packed"), tr("Изменён", "Modified")],
      widths: [380, 90, 90, 140],
      cell: (r, c) => {
        const e = shown[r]!;
        if (c === 0) return { text: e.path };
        if (c === 1) return { text: formatSize(e.size), kind: "num" };
        if (c === 2) return { text: e.packed === undefined ? "" : formatSize(e.packed), kind: "num" };
        return { text: e.modified ?? "" };
      },
      full: (r) => shown[r]!.path,
    });
    summary();
  };
  const filter = h("input", {
    placeholder: tr("Фильтр по пути", "Filter by path"),
    oninput: () => {
      const q = filter.value.toLowerCase();
      shown = entries.filter((e) => e.path.toLowerCase().includes(q));
      render();
    },
  });
  grid.el.addEventListener("dblclick", (e) => (e.target as HTMLElement).dataset.r && void open());
  grid.el.addEventListener("keydown", (e) => e.key === "Enter" && void open());
  root.append(
    h(
      "div",
      { className: "bar" },
      filter,
      value,
      h("button", { textContent: tr("Открыть", "Open"), title: tr("Enter или двойной клик", "Enter or double-click"), onclick: () => void open() }),
      h("button", {
        textContent: tr("Извлечь…", "Extract…"),
        onclick: () => void run((e, bytes) => saveFile(baseName(e.path), bytes)),
      }),
    ),
    grid.el,
  );
  render();
};
export default archive;
