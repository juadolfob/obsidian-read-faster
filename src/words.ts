// Pure word logic: cut runs of text into words and describe each one. No DOM in here, so it is easy to test.

export type BlockKind = "paragraph" | "heading" | "item" | "cell" | "code" | "object";
export type WordKind = "word" | "number" | "object";

/** One run is the text of a single block (a paragraph, a heading, a list item...), as the pieces (text nodes) it is made of. */
export interface Token {
  text: string;
  startSeg: number;
  startOff: number;
  endSeg: number;
  endOff: number;
}

export interface WordInfo {
  text: string;
  /** Letters and digits only: what the reader actually has to read. */
  len: number;
  kind: WordKind;
  block: BlockKind;
  sentenceEnd: boolean;
  /** A comma, colon, dash, or the end of a sentence follows. */
  clauseEnd: boolean;
  blockStart: boolean;
  blockEnd: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;
const CLOSERS = /[)\]}"'”’»›*_`~]+$/;
const SENTENCE_END = /[.!?…]+$/;

/** Words that end in a full stop but do not end the sentence. */
const ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "fig", "no", "approx", "e.g", "i.e", "cf", "al", "inc", "ltd", "co", "mt", "gen", "col", "sgt", "capt", "dept", "est", "vol",
]);

export function hasWordChars(text: string): boolean {
  return WORD_CHAR.test(text);
}

/** Cut a run into words. A word that crosses two pieces (like "**bo**ld") stays one word. */
export function tokenizeRun(segs: string[]): Token[] {
  const out: Token[] = [];
  let text = "";
  let startSeg = -1;
  let startOff = 0;
  let lastSeg = 0;
  let lastOff = 0;
  const finish = () => {
    if (startSeg >= 0 && hasWordChars(text)) out.push({ text, startSeg, startOff, endSeg: lastSeg, endOff: lastOff + 1 });
    startSeg = -1;
    text = "";
  };
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    for (let i = 0; i < seg.length; i++) {
      const space = /\s/.test(seg[i]);
      if (space) {
        if (startSeg >= 0) finish();
      } else {
        if (startSeg < 0) {
          startSeg = s;
          startOff = i;
        }
        text += seg[i];
        lastSeg = s;
        lastOff = i;
      }
    }
  }
  if (startSeg >= 0) finish();
  return out;
}

function stripClosers(text: string): string {
  return text.replace(CLOSERS, "");
}

/** Does the word, followed by `next`, end a sentence? */
export function endsSentence(text: string, next: string | undefined): boolean {
  const t = stripClosers(text);
  if (!SENTENCE_END.test(t)) return false;
  if (/[!?…]$/.test(t)) return true;
  // It ends in a full stop. Initials ("J."), abbreviations ("Dr.") and "e.g." do not end a sentence.
  const bare = t.replace(/\.+$/, "");
  if (/^\p{Lu}$/u.test(bare)) return false;
  if (ABBREVIATIONS.has(bare.toLowerCase())) return false;
  if (next !== undefined) {
    const first = stripOpeners(next);
    if (/^[\p{Ll}\d]/u.test(first)) return false;
  }
  return true;
}

function stripOpeners(text: string): string {
  return text.replace(/^["'“‘«‹(\[{*_`~]+/, "");
}

export function endsClause(text: string): boolean {
  const t = stripClosers(text);
  return SENTENCE_END.test(t) || /[,;:—–]$/.test(t);
}

function isNumberish(text: string): boolean {
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const digits = (text.match(/\p{N}/gu) ?? []).length;
  return digits > 0 && digits >= letters;
}

/** Describe the words of one run: where sentences and blocks end. */
export function describeRun(tokens: Token[], block: BlockKind): WordInfo[] {
  const out: WordInfo[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const text = tokens[i].text;
    const last = i === tokens.length - 1;
    const len = (text.match(/[\p{L}\p{N}]/gu) ?? []).length || 1;
    out.push({
      text,
      len,
      kind: isNumberish(text) ? "number" : "word",
      block,
      sentenceEnd: last || endsSentence(text, tokens[i + 1]?.text),
      clauseEnd: last || endsClause(text),
      blockStart: i === 0,
      blockEnd: last,
    });
  }
  return out;
}

/** A picture, an equation or a diagram: one stop for the highlight. */
export function objectWord(label = "object"): WordInfo {
  return { text: label, len: 1, kind: "object", block: "object", sentenceEnd: true, clauseEnd: true, blockStart: true, blockEnd: true };
}

/** One piece of text and the words that touch it, in order. Used to find the word under a tap. */
export interface Portion {
  word: number;
  start: number;
  end: number;
}

/** Find the word at `offset` in a piece of text. A tap between two words picks the nearer one. Returns -1 if there are none. */
export function wordAtOffset(portions: Portion[], offset: number): number {
  if (!portions.length) return -1;
  let lo = 0;
  let hi = portions.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (portions[mid].start <= offset) lo = mid;
    else hi = mid - 1;
  }
  const p = portions[lo];
  if (offset <= p.end) return p.word;
  const next = portions[lo + 1];
  if (!next) return p.word;
  return offset - p.end <= next.start - offset ? p.word : next.word;
}
