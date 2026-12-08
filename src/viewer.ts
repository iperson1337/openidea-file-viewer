import type { Source } from "./source";

export interface Ctx {
  readonly src: Source;
  readonly root: HTMLElement;
  /** Срабатывает, когда просмотрщик закрыт: остановить чтение, освободить ресурсы. */
  readonly signal: AbortSignal;
  status(text: string): void;
  /** Читает файл целиком; больше `soft` байт — сначала спросит, больше `hard` — откажет. */
  load(soft: number, hard: number): Promise<Uint8Array<ArrayBuffer>>;
  /** Открывает вложенный файл поверх текущего. */
  open(src: Source): void;
}

export type Viewer = (ctx: Ctx) => Promise<void>;
export const MB = 1024 * 1024;
