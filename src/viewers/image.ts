import { extension } from "../kinds";
import { h, formatSize } from "../ui";
import { MB, type Viewer } from "../viewer";

const image: Viewer = async (ctx) => {
  const ext = extension(ctx.src.name);
  const type = { svg: "image/svg+xml", jpg: "image/jpeg", ico: "image/x-icon" }[ext] ?? `image/${ext}`;
  const url = URL.createObjectURL(new Blob([await ctx.load(50 * MB, 200 * MB)], { type }));
  ctx.signal.addEventListener("abort", () => URL.revokeObjectURL(url));
  const img = h("img", { src: url, className: "checker" });
  await img.decode().catch(() => {
    throw new Error("Картинка повреждена или формат не поддерживается.");
  });
  const stage = h("div", { className: "stage fit", title: "Клик — вписать / 100%" }, img);
  stage.onclick = () => stage.classList.toggle("fit");
  ctx.root.append(stage);
  ctx.status(`${img.naturalWidth}×${img.naturalHeight} · ${formatSize(ctx.src.size)}`);
};
export default image;
