import { tr } from "../i18n";
import { FloatType } from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { TGALoader } from "three/examples/jsm/loaders/TGALoader.js";
import { extension } from "../kinds";
import { saveFile } from "../source";
import { formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

interface Pixels {
  width: number;
  height: number;
  data: Float32Array | Uint8Array;
}

const texture: Viewer = async (ctx) => {
  const ext = extension(ctx.src.name);
  const { buffer } = await ctx.load(60 * MB, 400 * MB);
  const hdr = ext !== "tga";
  const parsed =
    ext === "exr"
      ? new EXRLoader().setDataType(FloatType).parse(buffer)
      : ext === "hdr"
        ? new HDRLoader().setDataType(FloatType).parse(buffer)
        : new TGALoader().parse(buffer);
  const { width, height, data } = parsed as unknown as Pixels;
  if (!data || !width || !height) throw new Error(tr("Файл повреждён или вариант формата не поддерживается.", "The file is damaged or this variant of the format is not supported."));
  // EXR из одного канала приходит без цвета.
  const step = Math.round(data.length / (width * height));
  // EXRLoader отдаёт строки снизу вверх, под WebGL.
  const flip = ext === "exr";

  const canvas = h("canvas", { width, height });
  const paint = () => {
    const out = new ImageData(width, height);
    const gain = 2 ** Number(exposure.value);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = ((flip ? height - 1 - y : y) * width + x) * step;
        const o = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const v = data[i + (step < 3 ? 0 : c)]!;
          out.data[o + c] = hdr ? 255 * Math.max(0, v * gain) ** (1 / 2.2) : v;
        }
        out.data[o + 3] = !hdr && step === 4 ? data[i + 3]! : 255;
      }
    canvas.getContext("2d")!.putImageData(out, 0, 0);
  };
  const exposure = h("input", { type: "range", min: "-8", max: "8", step: "0.25", value: "0", onchange: paint });
  const stage = h("div", { className: "stage fit checker", title: tr("Клик — вписать / 100%", "Click: fit / 100%") }, canvas);
  stage.onclick = () => stage.classList.toggle("fit");
  ctx.root.append(
    h(
      "div",
      { className: "bar" },
      hdr && h("label", {}, tr("Экспозиция ", "Exposure "), exposure),
      h("span", { className: "grow" }),
      h("button", {
        textContent: "PNG…",
        onclick: () => canvas.toBlob((b) => b && void saveFile(ctx.src.name.replace(/\.\w+$/, ".png"), b)),
      }),
    ),
    stage,
  );
  paint();
  ctx.status(`${width}×${height} · ${formatSize(ctx.src.size)}`);
};
export default texture;
