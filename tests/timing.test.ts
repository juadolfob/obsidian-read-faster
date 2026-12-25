import { test } from "node:test";
import assert from "node:assert/strict";
import { clampWpm, DEFAULT_TIMING, minutesLeft, rampSpeed, rangeMs, wordMs, wordWeight } from "../src/timing.ts";
import { describeRun, objectWord, tokenizeRun } from "../src/words.ts";
import type { Timing } from "../src/timing.ts";

const run = (text: string, block: "paragraph" | "heading" | "item" = "paragraph") => describeRun(tokenizeRun([text]), block);
const t = (over: Partial<Timing> = {}): Timing => ({ ...DEFAULT_TIMING, wpm: 300, ...over });

test("a plain word takes 60000 / wpm", () => {
  const [a, b] = run("cat sat");
  assert.equal(wordMs(a, t()), 200);
  assert.equal(wordMs(a, t({ wpm: 600 })), 100);
  assert.ok(wordMs(b, t()) > 200); // last word of the block: paragraph pause
});

test("commas and full stops add pauses; the biggest applies, they do not stack", () => {
  const w = run("one, two. Three");
  assert.equal(wordMs(w[0], t()), 200 * (1 + 0.5));
  assert.ok(Math.abs(wordMs(w[1], t()) - 440) < 1e-6);
  const end = run("one. two.")[1]; // sentence end and paragraph end together
  assert.equal(wordMs(end, t()), 200 * (1 + 1.6));
});

test("paragraph end, heading end and list item end pause in different amounts", () => {
  const p = wordMs(run("a b")[1], t());
  const h = wordMs(run("a b", "heading")[1], t());
  const i = wordMs(run("a b", "item")[1], t());
  assert.ok(h > p && p > i);
});

test("long words and numbers take a little more, but only a little", () => {
  const [short, long, huge, num] = run("cat transportation incomprehensibilities 2024");
  assert.equal(wordWeight(short, t()), 1);
  assert.ok(wordWeight(long, t()) > 1.2 && wordWeight(long, t()) < 1.9);
  assert.equal(wordWeight(huge, t()), 1.6); // capped
  assert.equal(wordWeight(num, t()), 1.25);
});

test("objects (pictures, equations) take fixed time whatever the speed", () => {
  assert.equal(wordMs(objectWord(), t({ wpm: 100 })), 2500);
  assert.equal(wordMs(objectWord(), t({ wpm: 1000 })), 2500);
});

test("ramp-up: slower at first, full speed after rampWords", () => {
  const w = run("cat sat on the mat today")[0];
  const ramp = t({ rampWords: 10 });
  assert.equal(rampSpeed(0, ramp), 0.5);
  assert.equal(rampSpeed(5, ramp), 0.75);
  assert.equal(rampSpeed(10, ramp), 1);
  assert.equal(rampSpeed(99, ramp), 1);
  assert.equal(rampSpeed(0, t()), 1);
  assert.equal(wordMs(w, ramp, 0), 400);
  assert.equal(wordMs(w, ramp, 10), 200);
  assert.equal(wordMs(w, ramp), 200);
});

test("rangeMs adds up and respects ramp-up per word", () => {
  const w = run("cat sat on the mat");
  const flat = rangeMs(w, 0, 3, t());
  assert.equal(flat, 800);
  const ramped = rangeMs(w, 0, 1, t({ rampWords: 2 }), 0);
  assert.equal(ramped, 400 + 200 / 0.75);
  assert.equal(rangeMs(w, 3, 99, t()), wordMs(w[3], t()) + wordMs(w[4], t()));
});

test("wpm is clamped to something sane", () => {
  assert.equal(clampWpm(5), 60);
  assert.equal(clampWpm(99999), 1500);
  assert.equal(clampWpm(301.6), 302);
  assert.equal(clampWpm(NaN), 300);
});

test("a long plain text reads at about its speed", () => {
  const text = Array.from({ length: 300 }, (_, i) => `word${i % 7 === 0 ? "ish" : ""}`).join(" ");
  const w = run(text);
  const minutes = minutesLeft(w, 0, t());
  assert.ok(minutes > 0.95 && minutes < 1.2, `got ${minutes}`);
});
