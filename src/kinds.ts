import type { Source } from "./source";
import type { Viewer } from "./viewer";

const VIEWERS = {
  sheet: ["Таблица", () => import("./viewers/sheet")],
  docx: ["Документ Word", () => import("./viewers/docx")],
  sqlite: ["База SQLite", () => import("./viewers/sqlite")],
  archive: ["Архив", () => import("./viewers/archive")],
  font: ["Шрифт", () => import("./viewers/font")],
  media: ["Аудио и видео", () => import("./viewers/media")],
  model: ["3D-модель", () => import("./viewers/model")],
  psd: ["PSD", () => import("./viewers/psd")],
  texture: ["Текстура", () => import("./viewers/texture")],
  image: ["Картинка", () => import("./viewers/image")],
  text: ["Текст", () => import("./viewers/text")],
  hex: ["Hex", () => import("./viewers/hex")],
} satisfies Record<string, [string, () => Promise<{ default: Viewer }>]>;

export type Kind = keyof typeof VIEWERS;
export const kindTitle = (kind: Kind): string => VIEWERS[kind][0];
export const loadViewer = async (kind: Kind): Promise<Viewer> => (await VIEWERS[kind][1]()).default;

const EXTENSIONS: Partial<Record<Kind, string>> = {
  sheet: "xlsx xlsm xlsb xls ods",
  docx: "docx",
  sqlite: "sqlite sqlite3 db db3 s3db",
  archive: "zip jar war ear aar apk whl nupkg vsix oiplugin tar tgz gz",
  font: "ttf otf woff woff2",
  media: "mp3 wav flac m4a aac ogg oga opus mp4 m4v mov webm ogv mkv",
  model: "glb gltf obj stl fbx ply dae",
  psd: "psd psb",
  texture: "hdr exr tga",
  image: "png jpg jpeg gif webp avif bmp ico svg",
};
const BY_EXT = new Map<string, Kind>();
for (const [kind, list] of Object.entries(EXTENSIONS)) for (const e of list.split(" ")) BY_EXT.set(e, kind as Kind);

export const extension = (name: string): string => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

export const startsWith = (b: Uint8Array, magic: string): boolean =>
  b.length >= magic.length && [...magic].every((c, i) => b[i] === c.charCodeAt(0));

/** Чем открыть файл. Расширение проверяется по содержимому: `Thumbs.db` — не SQLite. */
export async function detect(src: Source): Promise<{ kind: Kind; notice?: string }> {
  const head = await src.read(0, 8192);
  const ext = extension(src.name);
  const byExt = BY_EXT.get(ext);
  const zip = startsWith(head, "PK");
  const binary = head.includes(0);
  const fallback: Kind = startsWith(head, "SQLite format 3\0") ? "sqlite" : zip ? "archive" : binary ? "hex" : "text";
  const valid: Partial<Record<Kind, boolean>> = {
    sqlite: fallback === "sqlite",
    docx: zip,
    psd: startsWith(head, "8BPS"),
    // ZIP ищется с конца: исполняемый jar Spring Boot начинается с shell-скрипта.
    archive: !/^t?gz$/.test(ext) || startsWith(head, "\x1f\x8b"),
    model: ext !== "obj" || !binary,
  };
  if (!byExt) return { kind: fallback };
  if (valid[byExt] === false)
    return { kind: fallback, notice: `Содержимое не похоже на «${kindTitle(byExt)}», хотя расширение .${ext}.` };
  return { kind: byExt };
}
