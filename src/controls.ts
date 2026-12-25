// The control bar: big touch buttons at the bottom on a phone, a slim bar on a computer.
import { Menu, setIcon } from "obsidian";
import { MAX_WPM, MIN_WPM } from "./timing.ts";
import type { Mode } from "./units.ts";

export interface Handlers {
  toggle(): void;
  back(): void;
  forward(): void;
  setWpm(wpm: number): void;
  nudgeWpm(by: number): void;
  /** The highlight should cover something else. `words` is 1 to 3, and only for "words". */
  cover(mode: Mode, words?: number): void;
  toggleLimit(): void;
  moreSettings(): void;
  close(): void;
}

/** What the highlight can cover, from small to large. */
const CHOICES: { mode: Mode; words?: number; title: string }[] = [
  { mode: "words", words: 1, title: "1 word" },
  { mode: "words", words: 2, title: "2 words" },
  { mode: "words", words: 3, title: "3 words" },
  { mode: "phrase", title: "Phrase" },
  { mode: "line", title: "Line" },
  { mode: "sentence", title: "Sentence" },
];

export interface Cover {
  mode: Mode;
  words: number;
  /** The most words of a line taken at once, 0 for no limit. */
  maxLine: number;
}

export class Controls {
  readonly el: HTMLElement;
  private play: HTMLButtonElement;
  private slider: HTMLInputElement;
  private wpmLabel: HTMLElement;
  private left: HTMLElement;
  private fill: HTMLElement;
  private modeBtn: HTMLButtonElement;
  private modeText: HTMLElement;
  private cover: Cover;
  private handlers: Handlers;
  /** The drop-down is open: keys belong to it. */
  menuOpen = false;

  constructor(parent: HTMLElement, h: Handlers, wpm: number, cover: Cover) {
    this.handlers = h;
    this.cover = cover;
    this.el = parent.createDiv({ cls: "rf-ui rf-bar" });
    const track = this.el.createDiv({ cls: "rf-progress" });
    this.fill = track.createDiv({ cls: "rf-progress-fill" });

    const info = this.el.createDiv({ cls: "rf-info" });
    this.left = info.createSpan({ cls: "rf-left" });
    this.modeBtn = this.button(info, "rf-mode", "", "What the highlight covers", () => this.openMenu());
    this.modeBtn.setAttribute("aria-haspopup", "menu");
    setIcon(this.modeBtn.createSpan({ cls: "rf-mode-icon" }), "sliders-horizontal");
    this.modeText = this.modeBtn.createSpan({ cls: "rf-mode-text" });
    setIcon(this.modeBtn.createSpan({ cls: "rf-mode-arrow" }), "chevron-down");
    this.button(info, "rf-close", "x", "Stop pacing", () => h.close());

    const speed = this.el.createDiv({ cls: "rf-speed" });
    this.button(speed, "rf-step", "minus", "Slower", () => h.nudgeWpm(-10));
    this.slider = speed.createEl("input", { cls: "rf-slider", attr: { type: "range", min: String(MIN_WPM), max: "1000", step: "10", "aria-label": "Words per minute" } });
    this.slider.addEventListener("input", () => h.setWpm(this.slider.valueAsNumber));
    this.button(speed, "rf-step rf-plus", "plus", "Faster", () => h.nudgeWpm(10));
    this.wpmLabel = speed.createSpan({ cls: "rf-wpm" });

    const main = this.el.createDiv({ cls: "rf-main" });
    this.button(main, "rf-skip", "skip-back", "Back one sentence", () => h.back());
    this.play = this.button(main, "rf-play", "play", "Play", () => h.toggle());
    this.button(main, "rf-skip", "skip-forward", "Forward one sentence", () => h.forward());

    this.setWpm(wpm);
    this.setCover(cover);
    this.setPlaying(false);
  }

  private button(parent: HTMLElement, cls: string, icon: string, label: string, onClick: () => void): HTMLButtonElement {
    const b = parent.createEl("button", { cls: `rf-btn ${cls}`, attr: { "aria-label": label, type: "button" } });
    if (icon) setIcon(b, icon);
    // Keep the page's text selection and scroll position while using the bar.
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  setPlaying(playing: boolean) {
    this.play.empty();
    setIcon(this.play, playing ? "pause" : "play");
    this.play.setAttribute("aria-label", playing ? "Pause" : "Play");
    this.el.toggleClass("is-playing", playing);
  }

  setWpm(wpm: number) {
    this.wpmLabel.setText(`${wpm} wpm`);
    this.slider.value = String(Math.min(wpm, Math.min(1000, MAX_WPM)));
  }

  setCover(cover: Cover) {
    this.cover = cover;
    this.modeText.setText(CHOICES.find((c) => this.isOn(c))?.title ?? "");
  }

  private isOn(c: { mode: Mode; words?: number }): boolean {
    return c.mode === this.cover.mode && (c.words === undefined || c.words === this.cover.words);
  }

  private openMenu() {
    if (this.menuOpen) return;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Highlight").setIsLabel(true));
    for (const c of CHOICES) menu.addItem((i) => i.setTitle(c.title).setChecked(this.isOn(c)).onClick(() => this.handlers.cover(c.mode, c.words)));
    menu.addSeparator();
    const max = this.cover.maxLine;
    menu.addItem((i) => i.setTitle(max ? `Split lines longer than ${max} words` : "Split long lines").setChecked(max > 0).onClick(() => this.handlers.toggleLimit()));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("More settings").setIcon("settings").onClick(() => this.handlers.moreSettings()));
    this.menuOpen = true;
    // A moment later: the Esc that closes the menu must not close the pacer as well.
    menu.onHide(() => { window.setTimeout(() => { this.menuOpen = false; }, 0); });
    const r = this.modeBtn.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.top, width: r.width, overlap: true });
  }

  setProgress(fraction: number, minutesLeft: number, where = "") {
    this.fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10}%`;
    const m = minutesLeft;
    const time = m < 0.1 ? "" : m < 1 ? "<1 min left" : m < 90 ? `${Math.round(m)} min left` : `${(m / 60).toFixed(1)} h left`;
    this.left.setText(time && time + where);
  }

  destroy() {
    this.el.remove();
  }
}
