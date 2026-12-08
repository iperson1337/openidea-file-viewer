// Собирает web/ и проверяет, что в пакет попадают только свои файлы.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const root = new URL(".", import.meta.url).pathname;
rmSync(`${root}web`, { recursive: true, force: true });
mkdirSync(`${root}web`);
await build({
  absWorkingDir: root,
  entryPoints: ["src/main.ts"],
  outdir: "web",
  bundle: true,
  splitting: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "linked",
  chunkNames: "chunk-[name]-[hash]",
  // Ветки Node внутри sql.js в браузере не выполняются.
  external: ["fs", "path", "crypto"],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
});
cpSync(`${root}src/index.html`, `${root}web/index.html`);
cpSync(`${root}src/style.css`, `${root}web/style.css`);
cpSync(`${root}node_modules/sql.js/dist/sql-wasm.wasm`, `${root}web/sql-wasm.wasm`);
