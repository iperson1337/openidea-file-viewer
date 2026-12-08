// Открывает каждый образец в WebKit в тех же условиях, что OpenIDEA: sandbox-фрейм, её CSP и её мост.
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { webkit } from "playwright";
import * as XLSX from "xlsx";

const root = new URL("..", import.meta.url).pathname;
const samples = `${root}test/samples/`;
execFileSync("python3", ["-I", `${root}test/samples.py`]);
mkdirSync(`${root}test/out`, { recursive: true });
copyFileSync("/System/Library/Fonts/Supplemental/Arial.ttf", `${samples}a.ttf`);

const ws = XLSX.utils.aoa_to_sheet([["Штрихкод", "Артикул", "Дата", "Доля", "Сумма"], [4870001234567, "000123", new Date(Date.UTC(2026, 11, 8)), 0.125, 3], [2, "строка\nвторая"]], { UTC: true });
ws.D2.z = "0.0%";
ws.F2 = { t: "n", v: 46000, z: "[$-419]dd.mm.yyyy;@" };
ws["!ref"] = "A1:F3";
ws.E2.f = "1+2";
const wide = XLSX.utils.aoa_to_sheet(Array.from({ length: 20000 }, (_, r) => [r + 1, `Товар ${r + 1}`]));
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, ws, "Прайс");
XLSX.utils.book_append_sheet(book, wide, "Много");
for (const type of ["xlsx", "xls", "ods"]) writeFileSync(`${samples}a.${type}`, XLSX.write(book, { type: "buffer", bookType: type }));

const bridge = readFileSync(`${root}test/frame-bridge.js`, "utf8").trim().replace(/;$/, "");
const MIME = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", wasm: "application/wasm" };
const outside = [];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const self = `http://${req.headers.host}`;
  if (url.pathname === "/host") {
    res.setHeader("content-type", MIME.html);
    return res.end(`<!doctype html><body style="margin:0"><iframe sandbox="allow-scripts" src="/web/index.html" style="border:0;width:100vw;height:100vh"></iframe>
<script>window.saved=[];const name=${JSON.stringify(url.searchParams.get("f"))};const size=${statSync(samples + url.searchParams.get("f")).size};
addEventListener("message",async e=>{const m=e.data;if(m?.tag!=="openidea-view"||typeof m.call!=="number")return;const a=m.args||{};let value;
try{if(m.op==="document.get")value={version:0,text:"",readOnly:true,name};else if(m.op==="document.size")value=size;
else if(m.op==="document.readRange"){if(!(a.length<=1048576))throw Error("invalid byte range");value=new Uint8Array(await(await fetch("/range?f="+encodeURIComponent(name)+"&o="+a.offset+"&l="+a.length)).arrayBuffer())}
else if(m.op==="saveFile"){saved.push({name:a.name,text:new TextDecoder("utf-8",{ignoreBOM:true}).decode(a.bytes)});value="/x"}else throw Error("unknown "+m.op);
e.source.postMessage({tag:"openidea-view",reply:m.call,value},"*")}catch(err){e.source.postMessage({tag:"openidea-view",reply:m.call,error:err.message},"*")}})</script>`);
  }
  if (url.pathname === "/range") {
    const f = samples + url.searchParams.get("f");
    const offset = +url.searchParams.get("o");
    const buf = Buffer.alloc(Math.max(0, Math.min(+url.searchParams.get("l"), statSync(f).size - offset)));
    const fd = openSync(f, "r");
    readSync(fd, buf, 0, buf.length, offset);
    closeSync(fd);
    return res.end(buf);
  }
  const file = root + url.pathname.slice(1);
  if (!url.pathname.startsWith("/web/") || !existsSync(file)) {
    if (!["/favicon.ico", "/web/x.bin"].includes(url.pathname)) outside.push(url.pathname);
    res.statusCode = 404;
    return res.end();
  }
  const ext = file.split(".").pop();
  res.setHeader("content-type", MIME[ext] ?? "application/octet-stream");
  res.setHeader("access-control-allow-origin", "*");
  if (ext !== "html") return res.end(readFileSync(file));
  res.setHeader("content-security-policy", `sandbox allow-scripts; default-src 'none'; script-src ${self} 'unsafe-inline' 'wasm-unsafe-eval'; style-src ${self} 'unsafe-inline'; img-src ${self} data: blob:; font-src ${self} data:; media-src ${self} data: blob:; connect-src ${self} data: blob:`);
  res.end(`<script>(${bridge})(null);</script>` + readFileSync(file, "utf8"));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await webkit.launch();

let failed = 0;
let locale = "ru-KZ";
// `npm test -- файл…` — снимки своих файлов в тёмной теме, без проверок.
const own = process.argv.slice(2);
async function check(file, wanted, steps) {
  const page = await browser.newPage({ locale, viewport: { width: 1100, height: 650 } });
  const problems = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("request", (r) => /^(https?|wss?):/.test(r.url()) && !r.url().startsWith(base) && outside.push(r.url()));
  const f = page.frameLocator("iframe");
  try {
    await page.goto(`${base}/host?f=${encodeURIComponent(file)}`);
    if (wanted) await f.locator("body", { hasText: wanted }).waitFor({ timeout: 15000 });
    await steps?.(f, page, problems);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${root}test/out/${file}.png` });
    assert.deepEqual(problems, []);
    console.log("ok  ", file);
  } catch (e) {
    failed++;
    await page.screenshot({ path: `${root}test/out/${file}.png` });
    console.log("FAIL", file, "\n", e.message.slice(0, 900), "\n", problems.join("\n").slice(0, 900));
  }
  await page.close();
}
const status = (f) => f.locator(".status");
const has = (f, text) => f.locator("body", { hasText: text }).waitFor({ timeout: 8000 });
/** Верх красный, низ синий. */
const colors = async (f) => {
  const px = await f.locator("canvas").evaluate((c) => [1, c.height - 2].map((y) => [...c.getContext("2d").getImageData(3, y, 1, 1).data]));
  assert.deepEqual(px, [[255, 0, 0, 255], [0, 0, 255, 255]]);
};

if (own.length) {
  for (const path of own) {
    const file = `own-${path.split("/").pop()}`;
    copyFileSync(path, samples + file);
    await check(file, null, async (f, page) => {
      await page.waitForTimeout(3000);
      await page.evaluate(() => frames[0].postMessage({ tag: "openidea-view", theme: { dark: true, vars: { "--openidea-bg": "#1e1f22", "--openidea-bg-elevated": "#2b2d30", "--openidea-bg-hover": "#393b40", "--openidea-bg-selected": "#2e436e", "--openidea-bg-input": "#2b2d30", "--openidea-fg": "#dfe1e5", "--openidea-fg-muted": "#868a91", "--openidea-border": "#393b40" } } }, "*"));
      console.log("    ", await status(f).textContent());
    });
    rmSync(samples + file);
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
}

for (const ext of ["xlsx", "xls", "ods"])
  await check(`a.${ext}`, "4870001234567", async (f, page) => {
    for (const t of ["000123", ...(ext === "ods" ? [] : ["08.12.2026", "12.5%", "09.12.2025"]), "строка⏎вторая"]) await has(f, t);
    await f.getByRole("button", { name: "CSV…" }).click();
    await page.waitForFunction(() => window.saved.length);
    const { text } = await page.evaluate(() => window.saved[0]);
    assert.ok(text.startsWith('﻿Штрихкод;Артикул') && text.includes(`4870001234567;000123;${ext === "ods" ? "" : "08.12.2026"}`), text);
    await f.locator(".cell", { hasText: "4870001234567" }).click();
    await f.locator("body").evaluate(() => document.addEventListener("copy", () => (window.copied = getSelection().toString() || document.activeElement.value)));
    await page.keyboard.press("Meta+c");
    assert.equal(await f.locator("body").evaluate(() => window.copied), "4870001234567");
    await f.getByRole("button", { name: "Много" }).click();
    await f.getByPlaceholder("Найти на листе").fill("товар 19999");
    await f.getByPlaceholder("Найти на листе").press("Enter");
    await f.locator(".cell.sel", { hasText: "Товар 19999" }).waitFor();
  });
// Декодер Draco живёт в blob-воркере: фрейм его не пускает, поэтому Draco не поддержан.
await check("empty.bin", "Файл пуст", async (f, _p, problems) => {
  const worker = await f.locator("body").evaluate(() => new Promise((done) => {
    try {
      const w = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));
      w.onmessage = () => done("работает");
      w.onerror = () => done("запрещён");
    } catch { done("запрещён"); }
  }));
  assert.equal(worker, "запрещён");
  problems.length = 0;
});
await check("a.docx", "Договор поставки", async (f) => {
  await f.getByText("ссылка наружу").click();
  await has(f, "Ссылка: https://example.com/");
  await has(f, "Договор поставки");
});
await check("a.sqlite", "Товар 1", async (f) => {
  await has(f, "9007199254740993");
  await f.locator(".scroll").evaluate((e) => (e.scrollTop = 1e9));
  await has(f, "Товар 5000");
  await f.locator(".sql").fill('DELETE FROM "товары" WHERE id > 7; SELECT count(*) AS n, 40 + 2 AS answer FROM "товары"');
  await f.locator(".sql").press("Meta+Enter");
  await f.locator(".cell", { hasText: /^42$/ }).waitFor();
  await f.locator(".sql").fill("SELEC");
  await f.locator(".sql").press("Meta+Enter");
  await has(f, "Ошибка SQL");
});
await check("wal.db", "режиме WAL", (f) => has(f, "Товар 1"));
await check("Thumbs.db", "не похоже на", (f) => has(f, "D0CF11E0"));
await check("a.zip", "отчёт.txt", async (f, page) => {
  await f.locator(".cell", { hasText: "inner.zip" }).dblclick();
  await f.locator(".cell", { hasText: "глубоко/внутри.txt" }).dblclick();
  await has(f, "матрёшка");
  await f.getByRole("button", { name: "← Назад" }).click();
  await has(f, "глубоко/внутри.txt");
  await f.getByRole("button", { name: "← Назад" }).click();
  await f.locator(".cell", { hasText: "pic.png" }).dblclick();
  await has(f, "64×48");
  await page.screenshot({ path: `${root}test/out/zip-image.png` });
  await f.getByRole("button", { name: "← Назад" }).click();
  await f.locator(".cell", { hasText: "readme.txt" }).click();
  await f.getByRole("button", { name: "Извлечь…" }).click();
  await page.waitForFunction(() => window.saved.length);
  assert.ok((await page.evaluate(() => window.saved[0].text)).startsWith("привет из архива"));
});
await check("sfx.zip", "отчёт.txt", async (f) => {
  await f.locator(".cell", { hasText: "readme.txt" }).dblclick();
  await has(f, "привет из архива");
});
await check("broken.zip", "Оглавление ZIP не найдено", async (_f, _p, problems) => void (problems.length = 0));
for (const t of ["a.tar", "a.tar.gz"]) await check(t, "src/main.c", (f) => has(f, "файл.txt"));
await check("log.txt.gz", "log.txt", async (f) => {
  await f.locator(".cell", { hasText: "log.txt" }).first().dblclick();
  await has(f, "строка лога");
});
await check("a.ttf", "Arial", (f) => has(f, "Съешь же ещё"));
await check("a.wav", "0:02", (f) => f.locator("canvas.wave").waitFor());
await check("a.obj", "Треугольников: 4");
await check("a.stl", "Треугольников: 1");
await check("a.ply", "габариты 1 × 1 × 1");
await check("a.glb", "Треугольников: 1", (_f, page) => page.waitForTimeout(600));
await check("ext.gltf", "ссылается на соседние файлы", async (_f, _p, problems) => void (problems.length = 0));
await check("a.psd", "Группа", async (f) => {
  await has(f, "Фон внутри (скрыт)");
  await has(f, "слоёв: 2");
  await colors(f);
});
for (const t of ["a.tga", "a.hdr", "a.exr"]) await check(t, "16×8", colors);
await check("empty.bin", "Файл пуст");
await check("cp1251.log", "Ошибка записи", (f) => has(f, "windows-1251"));
await check("big.bin", "00000000", async (f, page) => {
  await f.getByPlaceholder("Найти").fill("NEEDLE");
  await f.getByPlaceholder("Найти").press("Enter");
  await has(f, "Найдено: 0xC800005");
  await f.locator(".hexrow i.sel", { hasText: "4E" }).waitFor();
  await f.locator(".scroll").focus();
  await page.keyboard.press("End");
  await f.locator(".hexrow", { hasText: "12BFFFF0" }).waitFor();
  await f.locator(".hexrow i", { hasText: "FF" }).waitFor();
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, -200);
  await f.locator(".hexrow", { hasText: "12BFFDC0" }).waitFor();
});

// Английский интерфейс: ни одной русской надписи вне содержимого файлов.
locale = "en-US";
const english = async (f) => {
  const text = await f.locator("#app").evaluate((app) => {
    const copy = app.cloneNode(true);
    for (const el of copy.querySelectorAll(".cell:not(.head), .side, .tabs, .doc, .font, textarea, pre")) el.remove();
    return copy.textContent + [...copy.querySelectorAll("*")].map((e) => `${e.title ?? ""} ${e.placeholder ?? ""}`).join(" ");
  });
  assert.doesNotMatch(text.replaceAll("товары", ""), /[А-Яа-яЁё]/);
};
await check("a.xlsx", "rows × 6 columns", async (f, page) => {
  await has(f, "2026-12-08");
  await f.getByRole("button", { name: "CSV…" }).click();
  await page.waitForFunction(() => window.saved.length);
  assert.ok((await page.evaluate(() => window.saved[0].text)).includes("4870001234567,000123,2026-12-08"));
  await english(f);
});
for (const [file, text] of [["a.sqlite", "5,000 rows"], ["wal.db", "WAL mode"], ["a.zip", "Files: 4 of 4"], ["a.ttf", "characters:"], ["a.wav", "loop"], ["a.glb", "Triangles: 1"], ["a.psd", "layers: 2"], ["a.hdr", "Exposure"], ["a.docx", "Договор"], ["big.bin", "300 MB"], ["Thumbs.db", "does not look like"], ["empty.bin", "The file is empty"]])
  await check(file, text, english);

await browser.close();
server.close();
if (outside.length) {
  failed++;
  console.log("FAIL: запросы наружу", [...new Set(outside)]);
} else console.log("ok   запросов наружу нет");
process.exit(failed ? 1 : 0);
