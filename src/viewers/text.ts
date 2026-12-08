import { tr } from "../i18n";
import { h, formatSize } from "../ui";
import { MB, type Viewer } from "../viewer";

const text: Viewer = async ({ src, root, signal, status }) => {
  const bytes = await src.read(0, 2 * MB);
  signal.throwIfAborted();
  const cut = src.size > bytes.length;
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "";
  let encoding = bom || "utf-8";
  let content: string;
  try {
    // stream: обрезанный на границе символ — не ошибка.
    content = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: cut });
  } catch {
    encoding = "windows-1251";
    content = new TextDecoder(encoding).decode(bytes);
  }
  if (cut) root.append(h("div", { className: "notice", textContent: tr(`Показаны первые ${formatSize(bytes.length)}.`, `Showing the first ${formatSize(bytes.length)}.`) }));
  root.append(h("pre", { className: "text", textContent: content, tabIndex: 0 }));
  status(`${formatSize(src.size)} · ${encoding}`);
};
export default text;
