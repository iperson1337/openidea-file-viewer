import { h } from "./ui";

/** Выше этого браузер теряет точность прокрутки: полоса становится пропорциональной. */
const MAX_HEIGHT = 8_000_000;

/** Прокрутка любого числа строк: `draw` рисует только видимое в `pane`, приклеенную к окну. */
export class VScroll {
  readonly el = h("div", { className: "scroll", tabIndex: 0 });
  readonly pane = h("div", { className: "pane" });
  private readonly spacer = h("div");
  private rows = 0;
  private top = 0;
  private expected = 0;
  private frame = 0;

  constructor(
    private readonly rowHeight: number,
    private readonly headHeight: number,
    private readonly draw: (top: number, count: number, left: number, width: number) => void,
    signal: AbortSignal,
  ) {
    this.el.append(this.pane, this.spacer);
    this.el.addEventListener("scroll", () => {
      if (this.scaled && Math.abs(this.el.scrollTop - this.expected) > 1.5)
        this.top = (this.el.scrollTop / this.range) * this.maxTop;
      this.redraw();
    });
    this.el.addEventListener(
      "wheel",
      (e) => {
        if (!this.scaled || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        e.preventDefault();
        this.scrollTo(this.first + e.deltaY / this.rowHeight);
      },
      { passive: false },
    );
    this.el.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const to = {
        ArrowUp: this.first - 1,
        ArrowDown: this.first + 1,
        PageUp: this.first - this.visible + 1,
        PageDown: this.first + this.visible - 1,
        Home: 0,
        End: this.rows,
      }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.scrollTo(to);
    });
    const observer = new ResizeObserver(() => this.layout());
    observer.observe(this.el);
    signal.addEventListener("abort", () => observer.disconnect());
  }

  private get full() {
    return this.rows * this.rowHeight + this.headHeight;
  }
  private get scaled() {
    return this.full > MAX_HEIGHT;
  }
  private get range() {
    return Math.max(1, this.el.scrollHeight - this.el.clientHeight);
  }
  get visible() {
    return Math.max(1, (this.el.clientHeight - this.headHeight) / this.rowHeight);
  }
  private get maxTop() {
    return Math.max(0, this.rows - this.visible);
  }
  private get first() {
    return this.scaled ? this.top : this.el.scrollTop / this.rowHeight;
  }

  setSize(rows: number, width: number) {
    this.rows = rows;
    this.spacer.style.width = `${width}px`;
    this.top = 0;
    this.el.scrollTo(0, 0);
    this.layout();
  }

  private layout() {
    const { clientWidth, clientHeight } = this.el;
    this.pane.style.width = `${clientWidth}px`;
    this.pane.style.height = `${clientHeight}px`;
    this.spacer.style.marginTop = `${-clientHeight}px`;
    this.spacer.style.height = `${Math.max(clientHeight, Math.min(this.full, MAX_HEIGHT))}px`;
    this.redraw();
  }

  scrollTo(row: number) {
    const top = Math.max(0, Math.min(row, this.maxTop));
    if (this.scaled) {
      this.top = top;
      this.expected = (top / (this.maxTop || 1)) * this.range;
      this.el.scrollTop = this.expected;
    } else this.el.scrollTop = top * this.rowHeight;
    this.redraw();
  }

  reveal(row: number) {
    if (row < this.first) this.scrollTo(row);
    else if (row + 1 > this.first + this.visible) this.scrollTo(row + 1 - this.visible);
  }

  redraw() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() =>
      this.draw(this.first, Math.ceil(this.visible) + 1, this.el.scrollLeft, this.el.clientWidth),
    );
  }
}
