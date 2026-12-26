// What the highlight runs over: a note as Obsidian draws it, or a book page in EPUB File Reader.
// The session (timing, highlight, controls, keys) is the same for both; everything that differs is here.
import type { ItemView, MarkdownView, TFile } from "obsidian";
import type { Controls } from "./controls.ts";
import type { PacerPort } from "./port.ts";
import { firstWordBelow, scrollTarget } from "./units.ts";
import type { Rect } from "./units.ts";

export interface Watcher {
  /** Sizes or positions changed; the words are the same. */
  layout(): void;
  /** Parts of the page were drawn again: look for the words anew, keeping the place. */
  redrawn(): void;
  /** Another page altogether (the next chapter), or the reader went somewhere else: start from what is showing. */
  elsewhere(newWords: boolean): void;
}

export interface Follow {
  /** The first line of the highlight, in page coordinates. */
  box: Rect;
  /** The first word, in window coordinates, measured now. */
  word: () => Rect;
  anchor: number;
  /** Jump instead of gliding. */
  instant: boolean;
}

export interface Surface {
  readonly view: ItemView;
  /** True once the page is no longer there to pace. */
  readonly gone: boolean;
  /** The element whose words are read, or null while a chapter loads. */
  readonly root: HTMLElement | null;
  /** Where the controls go. */
  readonly bar: HTMLElement;
  /** True while a panel or note covers the page: taps are not for the pacer. */
  readonly busy: boolean;
  /** The wheel or a finger moved the page: leave it alone for a moment. */
  readonly holdsScroll: boolean;
  /** A book: the controls get a strip of their own instead of lying over the page, and taps come to us before the reader. */
  readonly isBook: boolean;
  /** Put the layer for the highlight on the current page. */
  mount(): HTMLElement;
  /** Where page coordinates begin, in window coordinates. */
  origin(): { x: number; y: number };
  /** The first word on the screen. */
  firstShown(count: number, rectAt: (i: number) => Rect): number;
  /** The last word from `from` to `to` that is on the same page as `from`. */
  lastOnPage(from: number, to: number, rectAt: (i: number) => Rect): number;
  follow(f: Follow): void;
  /** Make room for the controls. */
  fit(controls: Controls, anchor: number): void;
  /** Go on to the next chapter. False when there is none. */
  next(): Promise<boolean>;
  watch(w: Watcher, controls: HTMLElement): void;
  destroy(): void;
}

export class NoteSurface implements Surface {
  readonly view: MarkdownView;
  readonly holdsScroll = true;
  readonly busy = false;
  readonly isBook = false;
  private path: string;
  private scroller: HTMLElement;
  private sizer: HTMLElement | null;
  private undo: (() => void)[] = [];
  private room = 0;

  constructor(view: MarkdownView, scroller: HTMLElement) {
    this.view = view;
    this.path = view.file?.path ?? "";
    this.scroller = scroller;
    this.sizer = scroller.querySelector<HTMLElement>(".markdown-preview-sizer");
    scroller.addClass("rf-pacing");
    view.contentEl.addClass("rf-host");
    this.undo.push(() => {
      scroller.removeClass("rf-pacing");
      scroller.style.removeProperty("--rf-room");
      view.contentEl.removeClass("rf-host");
    });
  }

  get gone() {
    const v = this.view;
    return !v.leaf || !v.containerEl.isConnected || v.getMode() !== "preview" || v.file?.path !== this.path;
  }

  get root() { return this.scroller; }
  get bar() { return this.view.contentEl; }

  mount(): HTMLElement {
    const layer = this.scroller.createDiv({ cls: "rf-overlay" });
    this.undo.push(() => layer.remove());
    return layer;
  }

  origin() {
    const s = this.scroller, c = s.getBoundingClientRect();
    return { x: c.left + s.clientLeft - s.scrollLeft, y: c.top + s.clientTop - s.scrollTop };
  }

  firstShown(count: number, rectAt: (i: number) => Rect): number {
    return firstWordBelow(count, (k) => rectAt(k).bottom, this.scroller.getBoundingClientRect().top + 4);
  }

  lastOnPage(_from: number, to: number): number { return to; }

  /** Scroll so the highlight rests at a steady height. */
  follow(f: Follow) {
    const s = this.scroller;
    const target = scrollTarget(f.box.top, this.room, f.anchor, s.scrollHeight - s.clientHeight);
    if (Math.abs(target - s.scrollTop) >= 3) s.scrollTo({ top: target, behavior: f.instant ? "auto" : "smooth" });
  }

  /** Room under the last line, so the end of the note can still rest at the steady height. */
  fit(controls: Controls, anchor: number) {
    // Some themes float Obsidian's status bar over the bottom of the note: lift our bar above it.
    const st = document.querySelector<HTMLElement>(".status-bar");
    let lift = 0;
    if (st && st.getClientRects().length) {
      const over = this.view.contentEl.getBoundingClientRect().bottom - st.getBoundingClientRect().top;
      if (over > 0 && over < 120) lift = Math.round(over);
    }
    controls.el.style.setProperty("--rf-lift", `${lift}px`);
    // The height of the page that the control bar does not cover.
    this.room = Math.max(120, this.scroller.clientHeight - controls.el.offsetHeight - lift);
    // Obsidian already leaves some space under a note: add what is missing.
    const has = this.sizer ? parseFloat(getComputedStyle(this.sizer).paddingBottom) || 0 : 0;
    this.scroller.style.setProperty("--rf-room", `${Math.max(0, Math.round(this.scroller.clientHeight - this.room * anchor - has))}px`);
  }

  next() { return Promise.resolve(false); }

  watch(w: Watcher, controls: HTMLElement) {
    const ro = new ResizeObserver(() => w.layout());
    ro.observe(this.scroller);
    if (this.sizer) ro.observe(this.sizer);
    ro.observe(controls);
    // Obsidian draws long notes a section at a time: look for words again when it changes the page.
    const mo = new MutationObserver(() => w.redrawn());
    mo.observe(this.sizer ?? this.scroller, { childList: true, subtree: true, characterData: true });
    this.undo.push(() => { ro.disconnect(); mo.disconnect(); });
  }

  destroy() { for (const u of this.undo.splice(0).reverse()) u(); }
}

const pathOf = (view: ItemView) => (view as ItemView & { file?: TFile | null }).file?.path ?? "";

export class BookSurface implements Surface {
  readonly view: ItemView;
  readonly isBook = true;
  private path: string;
  private port: PacerPort;
  private layer: HTMLElement | null = null;
  private stop: (() => void)[] = [];

  constructor(view: ItemView, port: PacerPort) {
    this.view = view;
    this.port = port;
    this.path = pathOf(view);
    port.setPacing(true);
    this.stop.push(() => port.setPacing(false));
  }

  get gone() { return !this.view.leaf || !this.view.containerEl.isConnected || pathOf(this.view) !== this.path; }
  get root() { return this.port.doc?.body ?? null; }
  get bar() { return this.port.dock; }
  get busy() { return this.port.busy; }
  get holdsScroll() { return !this.port.paged; }
  private get page() { return this.port.doc!.documentElement; }

  /**
   * The highlight lives in the book's own page, so it moves along when the page does. It is styled here, piece by
   * piece and firmly, because neither Obsidian's style sheets nor ours reach in there, while the book's do.
   */
  mount(): HTMLElement {
    this.layer?.remove();
    const layer = createDiv({ attr: { "aria-hidden": "true", style: "all:initial!important;position:absolute!important;left:0!important;top:0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483646!important" } });
    this.port.doc!.body.append(layer);
    this.layer = layer;
    this.paint();
    return layer;
  }

  /** The highlight colour, chosen so the words stay sharp: it darkens a light page and lights up a dark one. */
  private paint() {
    if (!this.layer) return;
    const bg = (this.port.doc!.defaultView!.getComputedStyle(this.page).backgroundColor.match(/[\d.]+/g) ?? ["255", "255", "255"]).map(Number);
    const dark = (bg[0] * 299 + bg[1] * 587 + bg[2] * 114) / 1000 < 110;
    this.layer.style.setProperty("--rf-color", dark ? "rgb(92,74,0)" : "rgb(255,226,110)");
    this.layer.style.setProperty("mix-blend-mode", dark ? "screen" : "multiply", "important");
  }

  origin() {
    const r = this.layer!.getBoundingClientRect();
    return { x: r.left, y: r.top };
  }

  private pageOf(r: Rect) { return this.port.pageOf(new DOMRect(r.left, r.top, r.right - r.left, r.bottom - r.top)); }

  firstShown(count: number, rectAt: (i: number) => Rect): number {
    if (!this.port.paged) return firstWordBelow(count, (k) => rectAt(k).bottom, 4);
    return firstWordBelow(count, (k) => this.pageOf(rectAt(k)), this.port.page - 0.5);
  }

  lastOnPage(from: number, to: number, rectAt: (i: number) => Rect): number {
    if (!this.port.paged || to <= from) return to;
    const page = this.pageOf(rectAt(from));
    while (to > from && this.pageOf(rectAt(to)) > page) to--;
    return to;
  }

  follow(f: Follow) {
    if (this.port.paged) {
      const page = this.pageOf(f.word());
      if (page !== this.port.page) this.port.goPage(page);
      return;
    }
    const s = this.page;
    const target = scrollTarget(f.box.top, s.clientHeight, f.anchor, s.scrollHeight - s.clientHeight);
    if (Math.abs(target - s.scrollTop) >= 3) s.scrollTo({ top: target, behavior: f.instant ? "auto" : "smooth" });
  }

  fit() { /* the reader makes room by itself */ }

  next() { return this.port.nextChapter(); }

  watch(w: Watcher) {
    this.stop.push(this.port.onChange((what) => {
      if (what === "layout") { this.paint(); w.layout(); }
      else w.elsewhere(what === "chapter");
    }));
  }

  destroy() {
    this.layer?.remove();
    this.layer = null;
    for (const u of this.stop.splice(0).reverse()) u();
  }
}
