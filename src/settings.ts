import { MODES } from "./units.ts";
import type { Mode } from "./units.ts";
import { clampWpm, DEFAULT_TIMING } from "./timing.ts";
import type { Timing } from "./timing.ts";

export interface PaceSettings {
  wpm: number;
  mode: Mode;
  /** Words in "words" mode, 1 to 3. */
  wordCount: number;
  /** In "line" mode, a line with more words than this is taken in even parts. 0: no limit. */
  maxLine: number;
  rampUp: boolean;
  /** Where the highlight rests on the screen: 0 is the top, 1 the bottom. */
  anchor: number;
  /** Give pictures and equations their own stop. */
  stopOnObjects: boolean;
  objectSeconds: number;
  wakeLock: boolean;
}

export const DEFAULT_SETTINGS: PaceSettings = {
  wpm: 300,
  mode: "line",
  wordCount: 2,
  maxLine: 12,
  rampUp: false,
  anchor: 0.35,
  stopOnObjects: true,
  objectSeconds: 2.5,
  wakeLock: true,
};

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

/** Make saved data safe: unknown or broken values fall back to the defaults. */
export function cleanSettings(raw: unknown, defaults: PaceSettings = DEFAULT_SETTINGS): PaceSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    wpm: clampWpm(num(r.wpm, 0, 1e6, defaults.wpm)),
    mode: MODES.includes(r.mode as Mode) ? (r.mode as Mode) : defaults.mode,
    wordCount: Math.round(num(r.wordCount, 1, 3, defaults.wordCount)),
    maxLine: Math.round(num(r.maxLine, 0, 30, defaults.maxLine)),
    rampUp: bool(r.rampUp, defaults.rampUp),
    anchor: num(r.anchor, 0.1, 0.8, defaults.anchor),
    stopOnObjects: bool(r.stopOnObjects, defaults.stopOnObjects),
    objectSeconds: num(r.objectSeconds, 0.5, 10, defaults.objectSeconds),
    wakeLock: bool(r.wakeLock, defaults.wakeLock),
  };
}

export function timingFrom(s: PaceSettings): Timing {
  return { ...DEFAULT_TIMING, wpm: s.wpm, rampWords: s.rampUp ? 24 : 0, objectMs: Math.round(s.objectSeconds * 1000) };
}
