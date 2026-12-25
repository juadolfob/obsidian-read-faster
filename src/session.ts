// One pacing session over a note or a book: the word map, the moving highlight, the timer and the controls.
import { Controls } from "./controls.ts";
import type { Cover } from "./controls.ts";
import { DEFAULT_SETTINGS, timingFrom } from "./settings.ts";
import type { PaceSettings } from "./settings.ts";
import { clampWpm, minutesLeft, rangeMs } from "./timing.ts";
import type { Timing } from "./timing.ts";
import type { Surface } from "./surface.ts";
import { backSentence, forwardSentence, lineBoxes, lineEndIndex, unitEnd } from "./units.ts";
import type { Mode, Rect } from "./units.ts";
import { ScreenAwake } from "./wakelock.ts";
import { WordMap, buildWordMap } from "./wordmap.ts";

const INTERACTIVE = "a, button, input, textarea, select, summary, .internal-link, .external-link, .tag, .task-list-item-checkbox, .copy-code-button, .collapse-indicator, .heading-collapse-indicator, .rf-ui, [contenteditable='true']";
/** In a book, plain anchors (<a id>) often wrap whole headings: only real links are left to the reader. */
const BOOK_INTERACTIVE = "a[href], button, input, textarea, select, summary, audio, video";

export interface Host {
  settings: PaceSettings;
  save(): void;
  openSettings(): void;
  /** The session ended (closed, or the note went away). */
  ended(session: PaceSession): void;
}

export class PaceSession {
  readonly surface: Surface;
  private host: Host;
  private overlay: HTMLElement | null = null;
  private boxes: HTMLElement[] = [];
  private controls: Controls;
  private awake = new ScreenAwake();
  private map: WordMap;
  private pos = 0;
  private end = 0;
  private playing = false;
  private timer = 0;
  private due = 0;
  private since = 0;
  private geo = new Map<number, Rect>();
  private followAfter = 0;
  private undo: (() => void)[] = [];
  private pageUndo: (() => void)[] = [];
  private turning = false;
  private rebuildTimer = 0;
  private resizeTimer = 0;
  private destroyed = false;

  constructor(surface: Surface, host: Host) {
    this.surface = surface;
    this.host = host;
    this.undo.push(() => surface.destroy());
    this.map = this.build();

    this.controls = new Controls(
      surface.bar,
      {
        toggle: () => this.toggle(),
        back: () => this.back(),
        forward: () => this.forward(),
        setWpm: (n) => this.setWpm(n),
        nudgeWpm: (n) => this.setWpm(this.host.settings.wpm + n),
        cover: (mode, words) => this.setCover(mode, words),
        toggleLimit: () => this.toggleLimit(),
        moreSettings: () => { this.pause(); this.host.openSettings(); },
        close: () => this.close(),
      },
      host.settings.wpm,
      this.cover(),
    );
    this.controls.el.toggleClass("rf-docked", surface.isBook);
    this.undo.push(() => this.controls.destroy());

    this.mount();
    this.listen();
    this.fit();
    this.pos = this.startIndex();
    this.show(true, true);
  }

  // ---- the map and the geometry ----

  private build(): WordMap {
    const root = this.surface.root;
    return root ? buildWordMap(root, { stopOnObjects: this.host.settings.stopOnObjects }) : new WordMap(document);
  }

  /** Put the highlight on the page that is showing now, and listen to taps and keys there. */
  private mount() {
    for (const u of this.pageUndo.splice(0)) u();
    this.boxes = [];
    this.overlay = this.surface.root ? this.surface.mount() : null;
    this.listenToPage();
  }

  private fit() { this.surface.fit(this.controls, this.host.settings.anchor); }

  get wordCount(): number {
    return this.map.length;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  private timing(): Timing {
    return timingFrom(this.host.settings);
  }

  /** A word's rectangle in page coordinates: it does not change when the page scrolls. */
  private rect(i: number): Rect {
    let r = this.geo.get(i);
    if (r) return r;
    const b = this.map.rectAt(i);
    const o = this.surface.origin();
    r = { left: b.left - o.x, top: b.top - o.y, right: b.right - o.x, bottom: b.bottom - o.y };
    this.geo.set(i, r);
    return r;
  }

  private startIndex(): number {
    if (!this.map.length) return 0;
    const sel = this.selection();
    if (sel?.anchorNode) {
      const i = this.map.indexForPlace(sel.anchorNode, sel.anchorOffset);
      if (i >= 0) return i;
    }
    return this.surface.firstShown(this.map.length, (k) => this.map.rectAt(k));
  }

  /** Text the reader has selected on the page, if any. */
  private selection(): Selection | null {
    const root = this.surface.root;
    const sel = root?.ownerDocument.getSelection();
    return root && sel && !sel.isCollapsed && sel.anchorNode && root.contains(sel.anchorNode) ? sel : null;
  }

  private findAgain(anchor: { node: Node; offset: number } | null, oldIndex: number, text: string, next: string, map: WordMap): number {
    if (anchor && anchor.node.isConnected) {
      const i = map.indexForPlace(anchor.node, anchor.offset);
      if (i >= 0) return i;
    }
    // The page was drawn again: look for the same words close to where we were.
    for (let d = 0; d < 400; d++) {
      for (const j of d === 0 ? [oldIndex] : [oldIndex - d, oldIndex + d]) {
        const w = map.words[j];
        if (w && w.text === text && (map.words[j + 1]?.text ?? "") === next) return j;
      }
    }
    return Math.min(oldIndex, Math.max(0, map.length - 1));
  }

  private rebuild() {
    if (this.destroyed) return;
    const old = this.map;
    const anchor = old.anchorOf(this.pos);
    const text = old.words[this.pos]?.text ?? "";
    const next = old.words[this.pos + 1]?.text ?? "";
    const map = this.build();
    this.map = map;
    this.geo.clear();
    this.pos = map.length ? this.findAgain(anchor, this.pos, text, next, map) : 0;
    this.show(false, true);
  }

  /** The page changed under us: go on from what is showing now. */
  private restart(newWords: boolean) {
    if (this.destroyed) return;
    if (newWords) {
      this.map = this.build();
      this.mount();
      this.pos = 0;
    }
    this.geo.clear();
    this.followAfter = 0;
    if (!newWords && this.stillShown()) {
      this.show(false, true);
      return;
    }
    if (this.map.length) this.pos = this.surface.firstShown(this.map.length, (k) => this.map.rectAt(k));
    this.since = 0;
    this.show(true, true);
    if (this.playing && !this.turning) this.restartClock();
  }

  /** Is the highlight on the page the reader turned to? (Only pages can tell; a scrolled text always starts anew.) */
  private stillShown(): boolean {
    if (this.surface.holdsScroll || !this.map.length) return false;
    const first = this.surface.firstShown(this.map.length, (k) => this.map.rectAt(k));
    return this.pos >= first && this.surface.lastOnPage(first, this.pos, (k) => this.map.rectAt(k)) === this.pos;
  }

  // ---- drawing ----

  private unitOptions() {
    return {
      count: this.host.settings.wordCount,
      maxPhrase: 6,
      maxLine: this.host.settings.maxLine,
      lineEnd: (i: number) => lineEndIndex(this.map.words, i, (k) => this.rect(k)),
    };
  }

  private show(follow: boolean, instant: boolean) {
    const words = this.map.words;
    if (!words.length) {
      this.draw([]);
      return;
    }
    this.pos = Math.min(Math.max(0, this.pos), words.length - 1);
    this.end = this.surface.lastOnPage(this.pos, unitEnd(words, this.pos, this.host.settings.mode, this.unitOptions()), (k) => this.map.rectAt(k));
    const rects: Rect[] = [];
    for (let k = this.pos; k <= this.end; k++) rects.push(this.rect(k));
    const boxes = lineBoxes(rects);
    this.draw(boxes);
    if (follow && boxes.length) this.follow(boxes[0], instant);
    this.showProgress();
  }

  private showProgress() {
    const words = this.map.words;
    this.controls.setProgress(this.pos / Math.max(1, words.length - 1), minutesLeft(words, this.pos, this.timing()), this.surface.isBook ? " in chapter" : "");
  }

  private draw(boxes: Rect[]) {
    if (!this.overlay) return;
    while (this.boxes.length < boxes.length) this.boxes.push(this.surface.isBook ? bookBox(this.overlay) : this.overlay.createDiv({ cls: "rf-box" }));
    this.boxes.forEach((el, i) => {
      const b = boxes[i];
      el.style.visibility = b ? "visible" : "hidden";   // for books, where our style sheet does not reach
      if (!b) {
        el.addClass("rf-hidden");
        return;
      }
      el.removeClass("rf-hidden");
      const pad = 3;
      el.style.transform = `translate(${Math.round(b.left - pad)}px, ${Math.round(b.top - 1)}px)`;
      el.style.width = `${Math.round(b.right - b.left + pad * 2)}px`;
      el.style.height = `${Math.round(b.bottom - b.top + 2)}px`;
    });
  }

  /** Keep the highlight in view: scroll to a steady height, or turn the page. */
  private follow(box: Rect, instant: boolean) {
    if (Date.now() < this.followAfter) return;
    const slow = this.playing && this.unitMs() > 450;
    this.surface.follow({ box, word: () => this.map.rectAt(this.pos), anchor: this.host.settings.anchor, instant: instant || !slow });
  }

  // ---- the clock ----

  private unitMs(): number {
    return rangeMs(this.map.words, this.pos, this.end, this.timing(), this.since);
  }

  private schedule() {
    window.clearTimeout(this.timer);
    if (!this.playing) return;
    const now = performance.now();
    if (this.due < now - 1000) this.due = now;
    this.timer = window.setTimeout(() => this.tick(), Math.max(0, this.due - now));
  }

  /** Give the highlight its full time where it is now. */
  private restartClock() {
    this.due = performance.now() + this.unitMs();
    this.schedule();
  }

  private tick() {
    if (!this.playing || this.destroyed) return;
    this.since += this.end - this.pos + 1;
    const next = this.end + 1;
    if (next >= this.map.length) {
      void this.nextChapter();
      return;
    }
    this.pos = next;
    this.show(true, false);
    this.due += this.unitMs();
    this.schedule();
  }

  /** The words ran out: carry on in the next chapter, or stop at the end. */
  private async nextChapter() {
    if (this.turning) return;
    window.clearTimeout(this.timer);
    let more = false;
    do {
      this.turning = true;
      more = await this.surface.next();   // the page tells us about the new chapter before this returns
      this.turning = false;
      if (this.destroyed || !this.playing) return;
    } while (more && !this.map.length);   // nothing to read on it (a blank page): go on
    if (!more) this.pause();
    else this.restartClock();
  }

  play() {
    if (this.playing) return;
    if (!this.map.length) {
      if (!this.surface.isBook) return;
      this.setPlaying();
      void this.nextChapter();
      return;
    }
    if (this.pos >= this.map.length - 1 && this.end >= this.map.length - 1 && this.pos > 0 && this.atEnd()) this.pos = 0;
    this.setPlaying();
    this.show(true, false);
    this.restartClock();
  }

  private setPlaying() {
    this.playing = true;
    this.since = 0;
    this.followAfter = 0;
    this.controls.setPlaying(true);
    if (this.host.settings.wakeLock) void this.awake.hold();
  }

  private atEnd(): boolean {
    return this.end >= this.map.length - 1;
  }

  pause() {
    this.playing = false;
    window.clearTimeout(this.timer);
    this.awake.release();
    this.controls.setPlaying(false);
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(i: number) {
    if (!this.map.length) return;
    this.pos = Math.min(Math.max(0, i), this.map.length - 1);
    this.since = 0;
    this.followAfter = 0;
    this.show(true, !this.playing);
    if (this.playing) this.restartClock();
  }

  back() {
    this.seek(backSentence(this.map.words, this.pos));
  }

  forward() {
    this.seek(forwardSentence(this.map.words, this.pos));
  }

  setWpm(n: number) {
    this.host.settings.wpm = clampWpm(n);
    this.controls.setWpm(this.host.settings.wpm);
    this.showProgress();
    this.host.save();
  }

  /** The settings changed from outside (the settings tab). */
  refresh() {
    this.controls.setWpm(this.host.settings.wpm);
    this.controls.setCover(this.cover());
    this.fit();
    this.rebuild();
  }

  private cover(): Cover {
    const s = this.host.settings;
    return { mode: s.mode, words: s.wordCount, maxLine: s.maxLine };
  }

  /** Change what the highlight covers, from the drop-down. */
  private setCover(mode: Mode, words?: number) {
    this.host.settings.mode = mode;
    if (words) this.host.settings.wordCount = words;
    this.coverChanged();
  }

  private toggleLimit() {
    this.host.settings.maxLine = this.host.settings.maxLine ? 0 : DEFAULT_SETTINGS.maxLine;
    this.coverChanged();
  }

  private coverChanged() {
    this.controls.setCover(this.cover());
    this.host.save();
    this.show(true, true);
    if (this.playing) this.restartClock();
  }

  close() {
    this.destroy();
    this.host.ended(this);
  }

  // ---- events ----

  private listen() {
    const on = (t: EventTarget, type: string, fn: () => void) => {
      t.addEventListener(type, fn);
      this.undo.push(() => t.removeEventListener(type, fn));
    };
    const keys = (ev: KeyboardEvent) => this.onKey(ev);
    document.addEventListener("keydown", keys, { capture: true });
    this.undo.push(() => document.removeEventListener("keydown", keys, { capture: true }));

    // Layout changes: window size, phone rotation, fonts and pictures loading, sections drawn.
    const layout = () => {
      this.geo.clear();
      this.fit();
      window.cancelAnimationFrame(this.resizeTimer);
      this.resizeTimer = window.requestAnimationFrame(() => this.show(true, true));
    };
    const later = (ms: number, fn: () => void) => {
      window.clearTimeout(this.rebuildTimer);
      this.rebuildTimer = window.setTimeout(fn, ms);
    };
    this.surface.watch(
      {
        layout,
        redrawn: () => later(200, () => this.rebuild()),
        elsewhere: (newWords) => {
          // Chapters fly past while the reader drags the slider: wait until one stays.
          if (newWords && !this.turning) {
            window.clearTimeout(this.timer);
            later(80, () => this.restart(true));
          } else this.restart(newWords);
        },
      },
      this.controls.el,
    );
    on(window, "resize", layout);
    on(window, "orientationchange", layout);

    // A locked or hidden screen: stop, rather than run on unseen.
    on(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") this.pause();
    });
  }

  /** Taps, scrolling and keys on the page itself. A book's next chapter is a new page, so this runs again for each. */
  private listenToPage() {
    const root = this.surface.root;
    if (!root) return;
    const book = this.surface.isBook;
    const page: EventTarget = book ? root.ownerDocument : root;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      page.addEventListener(type, fn as EventListener, opts);
      this.pageUndo.push(() => page.removeEventListener(type, fn as EventListener, opts));
    };

    // A tap on the highlight (or on empty page) plays and pauses; a tap on another word jumps there.
    // In a book this comes before the reader's own taps (turn the page, show the bars), which wait until pacing ends.
    on("click", (ev) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.detail > 1 || this.surface.busy) return;
      const target = ev.target as Element | null;
      if (!target) return;
      if (target.closest(book ? BOOK_INTERACTIVE : INTERACTIVE)) {
        if (book) this.pause();   // a footnote or link opens: wait for the reader
        return;
      }
      if (this.selection()) return;
      if (book) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
      const i = this.map.indexAtPoint(ev.clientX, ev.clientY);
      if (i < 0 || (i >= this.pos && i <= this.end)) this.toggle();
      else this.seek(i);
    }, { capture: book });

    // When the reader scrolls by hand, the page stops following for a moment.
    const hold = () => { if (this.surface.holdsScroll) this.followAfter = Date.now() + 2500; };
    on("wheel", hold, { passive: true });
    on("touchmove", hold, { passive: true });
    if (book) {
      on("keydown", (ev) => {
        if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End)$/.test(ev.key)) hold();
        this.onKey(ev);
      }, { capture: true });
    }
  }

  private onKey(ev: KeyboardEvent) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const box = this.surface.view.containerEl;
    if (this.controls.menuOpen || this.surface.busy || !box.isShown() || box.closest(".workspace-leaf")?.classList.contains("mod-active") === false) return;
    switch (ev.key) {
      case " ":
        this.toggle();
        break;
      case "ArrowLeft":
        this.back();
        break;
      case "ArrowRight":
        this.forward();
        break;
      case "+":
      case "=":
        this.setWpm(this.host.settings.wpm + 10);
        break;
      case "-":
        this.setWpm(this.host.settings.wpm - 10);
        break;
      case "Escape":
        this.close();
        break;
      default:
        return;
    }
    ev.preventDefault();
    ev.stopPropagation();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pause();
    window.clearTimeout(this.rebuildTimer);
    window.cancelAnimationFrame(this.resizeTimer);
    for (const u of this.pageUndo.splice(0)) u();
    for (const u of this.undo.splice(0).reverse()) u();
  }
}

/** One line of the highlight inside a book, where our style sheet does not reach (see BookSurface.mount). */
function bookBox(layer: HTMLElement): HTMLElement {
  return layer.createDiv({ attr: { style: "all:initial;position:absolute!important;left:0;top:0;border-radius:4px;pointer-events:none!important;background-color:var(--rf-color)!important;transition:transform 90ms ease-out,width 90ms ease-out,height 90ms ease-out" } });
}
