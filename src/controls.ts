// The control bar: big touch buttons at the bottom on a phone, a slim bar on a computer.
import { setIcon } from "obsidian";
import { MAX_WPM, MIN_WPM } from "./timing.ts";
import type { Mode } from "./units.ts";

export interface Handlers {
  toggle(): void;
  back(): void;
  forward(): void;
  setWpm(wpm: number): void;
  nudgeWpm(by: number): void;
  cycleMode(): void;
  close(): void;
}

const MODE_LABEL: Record<Mode, string> = { line: "Line", words: "Words", phrase: "Phrase", sentence: "Sentence" };

export class Controls {
  readonly el: HTMLElement;
  private play: HTMLButtonElement;
  private slider: HTMLInputElement;
  private wpmLabel: HTMLElement;
  private left: HTMLElement;
  private fill: HTMLElement;
  private modeBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, h: Handlers, wpm: number, mode: Mode) {
    this.el = parent.createDiv({ cls: "rf-ui rf-bar" });
    const track = this.el.createDiv({ cls: "rf-progress" });
    this.fill = track.createDiv({ cls: "rf-progress-fill" });

    const info = this.el.createDiv({ cls: "rf-info" });
    this.wpmLabel = info.createSpan({ cls: "rf-wpm" });
    this.left = info.createSpan({ cls: "rf-left" });
    this.modeBtn = this.button(info, "rf-mode", "", "Change what the highlight covers", () => h.cycleMode());
    this.button(info, "rf-close", "x", "Stop pacing", () => h.close());

    const speed = this.el.createDiv({ cls: "rf-speed" });
    this.button(speed, "rf-step", "minus", "Slower", () => h.nudgeWpm(-10));
    this.slider = speed.createEl("input", { cls: "rf-slider", attr: { type: "range", min: String(MIN_WPM), max: "1000", step: "10", "aria-label": "Words per minute" } });
    this.slider.addEventListener("input", () => h.setWpm(this.slider.valueAsNumber));
    this.button(speed, "rf-step", "plus", "Faster", () => h.nudgeWpm(10));

    const main = this.el.createDiv({ cls: "rf-main" });
    this.button(main, "rf-skip", "skip-back", "Back one sentence", () => h.back());
    this.play = this.button(main, "rf-play", "play", "Play", () => h.toggle());
    this.button(main, "rf-skip", "skip-forward", "Forward one sentence", () => h.forward());

    this.setWpm(wpm);
    this.setMode(mode);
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

  setMode(mode: Mode) {
    this.modeBtn.setText(MODE_LABEL[mode]);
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
