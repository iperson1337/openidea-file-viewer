import { russian, tr } from "../i18n";
import { parseFont } from "../sfnt";
import { formatInt, formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

const SAMPLES = [
  "Съешь же ещё этих мягких французских булок, да выпей чаю",
  "Әә Ғғ Ққ Ңң Өө Ұұ Үү Һһ Іі — қазақша мәтін",
  "The quick brown fox jumps over the lazy dog",
  "0123456789 ₸ ₽ $ € № % & @ «» „“ — …",
];
const PAGE = 400;
/** Если таблицу символов не прочитать (woff2): латиница, кириллица, знаки. */
const COMMON = [[0x21, 0x7e], [0xa1, 0xff], [0x400, 0x4ff], [0x2010, 0x2044], [0x20a0, 0x20bf]] as const;
let counter = 0;

const font: Viewer = async (ctx) => {
  const { root, signal, src } = ctx;
  const bytes = await ctx.load(60 * MB, 200 * MB);
  const family = `viewer-${++counter}`;
  const face = new FontFace(family, bytes.buffer);
  await face.load().catch(() => {
    throw new Error(tr("Шрифт повреждён или формат не поддерживается.", "The font is damaged or its format is not supported."));
  });
  document.fonts.add(face);
  signal.addEventListener("abort", () => document.fonts.delete(face));
  const meta = await parseFont(bytes).catch(() => null);
  signal.throwIfAborted();

  const body = h("div", { className: "font", tabIndex: 0 });
  const samples = h("div");
  const text = h("input", { className: "grow", placeholder: tr("Свой текст", "Your text"), oninput: () => renderSamples() });
  const size = h("input", { type: "range", min: "10", max: "120", value: "28", title: tr("Размер", "Size"), oninput: () => renderSamples() });
  const renderSamples = () =>
    samples.replaceChildren(
      ...(text.value ? [12, 16, 24, 36, 48, 72].map((px) => [text.value, px] as const) : SAMPLES.map((s) => [s, +size.value] as const)).map(
        ([t, px]) => h("div", { className: "line", textContent: t, style: `font-size:${px}px` }),
      ),
    );
  renderSamples();
  body.style.fontFamily = `"${family}"`;
  const bar = h("div", { className: "bar" }, text, size);

  const axes = new Map(meta?.axes.map((a) => [a.tag, a.value]));
  for (const axis of meta?.axes ?? []) {
    const value = h("span", { className: "muted", textContent: String(axis.value) });
    const input = h("input", {
      type: "range",
      min: String(axis.min),
      max: String(axis.max),
      step: "any",
      oninput: () => {
        axes.set(axis.tag, +input.value);
        value.textContent = (+input.value).toFixed(0);
        body.style.fontVariationSettings = [...axes].map(([t, v]) => `"${t}" ${v}`).join(", ");
      },
    });
    input.value = String(axis.value);
    bar.append(h("label", { title: tr("Ось вариативного шрифта", "Variable font axis") }, `${axis.tag} `, input, value));
  }

  const codes = meta?.codes ?? COMMON.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
  const glyphs = h("div", { className: "glyphs" });
  let shown = 0;
  const more = h("button", { onclick: () => renderGlyphs(), style: "margin-top:8px;font-family:var(--ui)" });
  const renderGlyphs = () => {
    for (const code of codes.slice(shown, shown + PAGE)) {
      const id = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
      glyphs.append(h("div", { title: id }, String.fromCodePoint(code), h("small", { textContent: id })));
    }
    shown = Math.min(codes.length, shown + PAGE);
    more.hidden = shown >= codes.length;
    more.textContent = tr(`Ещё символы (${formatInt(codes.length - shown)})`, `More characters (${formatInt(codes.length - shown)})`);
  };
  renderGlyphs();
  body.append(samples, glyphs, more);
  if (!meta)
    root.append(h("div", { className: "notice", textContent: tr("Таблица символов не прочитана: показан общий набор, недостающие символы подставлены из системного шрифта.", "The character table could not be read: this is a common set, with missing characters taken from a system font.") }));
  else if (russian) {
    const has = new Set(meta.codes);
    const missing = [...new Set("ӘәҒғҚқҢңӨөҰұҮүҺһІі₸")].filter((c) => !has.has(c.codePointAt(0)!));
    if (missing.length)
      root.append(h("div", { className: "notice", textContent: `Нет казахских символов или тенге: ${missing.join(" ")} (в образце они из системного шрифта).` }));
  }
  root.append(bar, body);
  ctx.status([meta?.name, meta && tr(`символов: ${formatInt(meta.codes.length)}`, `characters: ${formatInt(meta.codes.length)}`), formatSize(src.size)].filter(Boolean).join(" · "));
};
export default font;
