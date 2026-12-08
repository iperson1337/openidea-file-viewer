type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], "style">> & {
  style?: string;
};

/** Создаёт элемент. Содержимое файлов попадает в DOM только текстом, innerHTML не используется. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props<K> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { style, ...rest } = props;
  if (style) el.style.cssText = style;
  Object.assign(el, rest);
  for (const c of children) if (c) el.append(c);
  return el;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  let v = bytes;
  let i = -1;
  while (v >= 1024 && i < 3) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${["КБ", "МБ", "ГБ", "ТБ"][i]}`;
}

export const formatInt = (n: number): string => n.toLocaleString("ru-RU");
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** CSV для русского Excel: разделитель «;» и BOM. */
export function toCsv(rows: Iterable<readonly string[]>): Blob {
  const parts: string[] = ["﻿"];
  for (const row of rows)
    parts.push(row.map((v) => (/[";\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(";"), "\r\n");
  return new Blob(parts);
}

/** Копирует текст в обработчике нажатия: без права `clipboard`, которое плагину не нужно. */
export function copyText(text: string): void {
  const back = document.activeElement as HTMLElement | null;
  const area = h("textarea", { value: text, style: "position:fixed;opacity:0" });
  document.body.append(area);
  area.select();
  document.execCommand("copy");
  area.remove();
  back?.focus();
}
