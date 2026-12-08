import { tr } from "../i18n";
import { renderAsync } from "docx-preview";
import { formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

const docx: Viewer = async (ctx) => {
  const bytes = await ctx.load(10 * MB, 100 * MB);
  const body = h("div", { className: "doc", tabIndex: 0 });
  // Стили библиотеки лежат внутри просмотрщика и уходят вместе с ним.
  const styles = h("div");
  ctx.root.append(styles, body);
  await renderAsync(bytes, body, styles, {
    // Шрифты из blob: запрещает CSP фрейма, data: разрешены.
    useBase64URL: true,
    // Вложенный чужой HTML не показываем.
    renderAltChunks: false,
    ignoreLastRenderedPageBreak: false,
  });
  let zoom = 100;
  const label = h("span", { textContent: "100%" });
  const set = (z: number) => {
    zoom = Math.max(40, Math.min(z, 250));
    body.style.setProperty("zoom", String(zoom / 100));
    label.textContent = `${zoom}%`;
  };
  ctx.root.prepend(
    h(
      "div",
      { className: "bar" },
      h("button", { textContent: "−", title: tr("Мельче", "Zoom out"), onclick: () => set(zoom - 10) }),
      label,
      h("button", { textContent: "+", title: tr("Крупнее", "Zoom in"), onclick: () => set(zoom + 10) }),
    ),
  );
  ctx.status(formatSize(ctx.src.size));
};
export default docx;
