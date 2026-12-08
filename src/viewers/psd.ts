import { tr } from "../i18n";
import { parsePsd } from "../psd";
import { saveFile } from "../source";
import { formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

const psd: Viewer = async (ctx) => {
  const image = parsePsd(await ctx.load(80 * MB, 800 * MB));
  const canvas = h("canvas", { width: image.width, height: image.height });
  canvas.getContext("2d")!.putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0);
  const stage = h("div", { className: "stage fit", title: tr("Клик — вписать / 100%", "Click: fit / 100%") }, canvas);
  stage.onclick = () => stage.classList.toggle("fit");
  ctx.root.append(
    h(
      "div",
      { className: "bar" },
      h("span", { className: "muted grow", textContent: tr("Сведённое изображение; слои — только список", "Merged image; layers are listed only") }),
      h("button", {
        textContent: "PNG…",
        onclick: () => canvas.toBlob((b) => b && void saveFile(ctx.src.name.replace(/\.\w+$/, ".png"), b)),
      }),
    ),
    h(
      "div",
      { className: "row" },
      !!image.layers.length &&
        h(
          "div",
          { className: "side" },
          ...image.layers.map((l) =>
            h("div", {
              className: `name${l.hidden ? " off" : ""}`,
              style: `padding:2px 6px 2px ${6 + l.depth * 14}px`,
              textContent: `${l.group ? "▾ " : ""}${l.name}${l.hidden ? tr(" (скрыт)", " (hidden)") : ""}`,
            }),
          ),
        ),
      stage,
    ),
  );
  ctx.status(tr(`${image.width}×${image.height} · ${image.mode}, ${image.depth} бит · слоёв: ${image.layers.filter((l) => !l.group).length} · ${formatSize(ctx.src.size)}`, `${image.width}×${image.height} · ${image.mode}, ${image.depth} bit · layers: ${image.layers.filter((l) => !l.group).length} · ${formatSize(ctx.src.size)}`));
};
export default psd;
