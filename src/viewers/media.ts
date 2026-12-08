import { tr } from "../i18n";
import { extension } from "../kinds";
import { formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

const TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", ogv: "video/ogg", mkv: "video/x-matroska",
  mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
  oga: "audio/ogg", opus: "audio/ogg",
};
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const media: Viewer = async (ctx) => {
  const { root, signal, src } = ctx;
  const ext = extension(src.name);
  const type = TYPES[ext] ?? "";
  const bytes = await ctx.load(300 * MB, 1500 * MB);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const video = type.startsWith("video/");
  const player = h(video ? "video" : "audio", { controls: true, src: url, preload: "metadata" });
  signal.addEventListener("abort", () => {
    player.pause();
    player.removeAttribute("src");
    player.load();
    URL.revokeObjectURL(url);
  });
  await new Promise<void>((resolve, reject) => {
    player.onloadedmetadata = () => resolve();
    player.onerror = () => reject(new Error(tr(`Системный проигрыватель не умеет этот формат или кодек (.${ext}).`, `The system player does not support this format or codec (.${ext}).`)));
  });
  const speed = h("select", { title: tr("Скорость", "Speed"), onchange: () => (player.playbackRate = Number(speed.value)) });
  for (const v of ["0.5", "0.75", "1", "1.25", "1.5", "2"]) speed.append(h("option", { value: v, textContent: `${v}×` }));
  speed.value = "1";
  const loop = h("input", { type: "checkbox", onchange: () => (player.loop = loop.checked) });
  const bar = h("div", { className: "bar" }, speed, h("label", {}, loop, tr(" по кругу", " loop")));
  const info = [Number.isFinite(player.duration) ? time(player.duration) : "", formatSize(src.size)];

  if (video) {
    const v = player as HTMLVideoElement;
    info.unshift(`${v.videoWidth}×${v.videoHeight}`);
    for (const [text, delta] of [[tr("−кадр", "−frame"), -1 / 25], [tr("+кадр", "+frame"), 1 / 25]] as const)
      bar.append(
        h("button", {
          textContent: text,
          title: tr("Шаг 1/25 секунды", "Step of 1/25 second"),
          onclick: () => {
            v.pause();
            v.currentTime += delta;
          },
        }),
      );
    root.append(bar, h("div", { className: "stage fit" }, v));
  } else {
    player.style.width = "100%";
    const canvas = h("canvas", { className: "wave" });
    root.append(bar, h("div", { className: "view", style: "padding:16px;gap:12px" }, canvas, player));
    // Волна — украшение: не разобралась, значит проигрываем без неё.
    if (src.size < 40 * MB) void drawWave(canvas, player, bytes, signal).catch(() => canvas.remove());
    else canvas.remove();
  }
  ctx.status(info.filter(Boolean).join(" · "));
};

async function drawWave(canvas: HTMLCanvasElement, player: HTMLMediaElement, bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  const audio = await new OfflineAudioContext(1, 1, 22_050).decodeAudioData(bytes.buffer);
  if (signal.aborted) return;
  const samples = audio.getChannelData(0);
  const g = canvas.getContext("2d")!;
  let peaks: number[] = [];
  const paint = () => {
    const style = getComputedStyle(document.body);
    const done = (player.currentTime / player.duration) * peaks.length;
    g.clearRect(0, 0, canvas.width, canvas.height);
    peaks.forEach((p, x) => {
      g.fillStyle = x < done ? style.getPropertyValue("--openidea-accent") || "#3574f0" : "#8889";
      const height = Math.max(1, p * canvas.height);
      g.fillRect(x, (canvas.height - height) / 2, 1, height);
    });
  };
  const observer = new ResizeObserver(() => {
    const width = Math.floor(canvas.clientWidth);
    if (!width) return;
    canvas.width = width;
    canvas.height = canvas.clientHeight;
    const step = samples.length / width;
    peaks = Array.from({ length: width }, (_, x) => {
      let max = 0;
      const end = Math.min(samples.length, (x + 1) * step);
      for (let i = Math.floor(x * step); i < end; i++) max = Math.max(max, Math.abs(samples[i]!));
      return Math.min(1, max);
    });
    paint();
  });
  observer.observe(canvas);
  signal.addEventListener("abort", () => observer.disconnect());
  player.addEventListener("timeupdate", paint);
  canvas.onclick = (e) => (player.currentTime = (e.offsetX / canvas.clientWidth) * player.duration);
}
export default media;
