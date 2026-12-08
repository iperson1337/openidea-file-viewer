import { tr } from "./i18n";
import { detect, kindTitle, loadViewer, type Kind } from "./kinds";
import { openHostFile, readAll, type Source } from "./source";
import { errorText, formatSize, h } from "./ui";

const app = document.getElementById("app")!;
const status = h("div", { className: "status" });
const back = h("button", { textContent: tr("← Назад", "← Back"), onclick: () => pop() });
const title = h("span", { className: "name grow" });
const mode = h("select", { title: tr("Чем показать", "View as"), onchange: () => void show(mode.value as Kind) });
const reload = h("button", { textContent: tr("Обновить", "Reload"), title: tr("Перечитать файл с диска", "Read the file from disk again"), onclick: () => void start() });
let view = h("div", { className: "view" });
app.append(h("div", { className: "bar" }, back, title, mode, reload), view, status);

/** Открытый файл и вложенные в него (файл из архива, архив в архиве…). */
let stack: Source[] = [];
let current = new AbortController();

function pop() {
  stack.pop();
  void show();
}

async function start() {
  try {
    stack = [await openHostFile()];
    await show();
  } catch (e) {
    view.replaceChildren(h("div", { className: "center" }, h("p", { textContent: errorText(e) })));
  }
}

async function show(forced?: Kind) {
  current.abort();
  const controller = (current = new AbortController());
  const { signal } = controller;
  const src = stack.at(-1)!;
  const root = h("div", { className: "view" });
  view.replaceWith(root);
  view = root;
  back.hidden = stack.length < 2;
  title.textContent = stack.map((s) => s.name).join("  ›  ");
  title.title = title.textContent;
  const setStatus = (text: string) => {
    if (!signal.aborted) status.textContent = text;
  };
  setStatus(formatSize(src.size));

  const message = (text: string, ...extra: Node[]) =>
    h("div", { className: "center" }, h("p", { textContent: text }), ...extra);

  try {
    if (!src.size) {
      mode.hidden = true;
      root.append(message(tr("Файл пуст.", "The file is empty.")));
      return;
    }
    const found = await detect(src);
    if (signal.aborted) return;
    const kind = forced ?? found.kind;
    mode.hidden = false;
    mode.replaceChildren(
      ...[...new Set<Kind>([found.kind, "text", "hex"])].map((k) => h("option", { value: k, textContent: kindTitle(k) })),
    );
    mode.value = kind;
    if (found.notice && !forced) root.append(h("div", { className: "notice", textContent: found.notice }));
    const body = h("div", { className: "view" });
    root.append(body);

    const viewer = await loadViewer(kind);
    if (signal.aborted) return;
    await viewer({
      src,
      root: body,
      signal,
      status: setStatus,
      open: (next) => {
        if (signal.aborted) return;
        stack.push(next);
        void show();
      },
      async load(soft, hard) {
        if (src.size > hard)
          throw new Error(tr(`Файл ${formatSize(src.size)}, предел для этого просмотра — ${formatSize(hard)}.`, `The file is ${formatSize(src.size)}; the limit for this view is ${formatSize(hard)}.`));
        if (src.size > soft)
          await new Promise<void>((resolve) => {
            const go = h("button", { textContent: tr("Открыть", "Open"), onclick: () => resolve() });
            body.replaceChildren(
              message(tr(`Файл большой: ${formatSize(src.size)}. Пока он разбирается, IDE может подвисать.`, `Large file: ${formatSize(src.size)}. The IDE may freeze while it is parsed.`), go),
            );
          });
        const bar = message(tr("Чтение…", "Reading…"));
        body.replaceChildren(bar);
        const bytes = await readAll(src, signal, (n) => {
          bar.textContent = tr(`Чтение… ${Math.floor((n / src.size) * 100)}%`, `Reading… ${Math.floor((n / src.size) * 100)}%`);
        });
        bar.textContent = tr("Разбор…", "Parsing…");
        // Дать надписи отрисоваться до долгого синхронного разбора.
        await new Promise((r) => setTimeout(r, 30));
        signal.throwIfAborted();
        body.replaceChildren();
        return bytes;
      },
    });
  } catch (e) {
    if (signal.aborted) return;
    console.error(e);
    // Просмотрщик мог успеть занять ресурсы.
    controller.abort();
    root.replaceChildren(
      message(
        tr(`Не удалось показать файл. ${errorText(e)}`, `Cannot show the file. ${errorText(e)}`),
        h("button", { textContent: tr("Открыть в hex", "Open as hex"), onclick: () => void show("hex") }),
      ),
    );
  }
}

// Ссылки из документов не должны уводить фрейм со страницы плагина.
addEventListener(
  "click",
  (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    const href = a?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
    else status.textContent = tr(`Ссылка: ${href}`, `Link: ${href}`);
  },
  true,
);

void start();
