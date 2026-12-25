// The word map: walks the rendered page and finds every word, in reading order.
// Each word can give a DOM Range and its rectangle. Ranges are made when first asked for
// (thousands of live Ranges slow the page down each time Obsidian changes it).
import { describeRun, objectWord, tokenizeRun, wordAtOffset } from "./words.ts";
import type { BlockKind, Portion, WordInfo } from "./words.ts";
import { wordRect } from "./units.ts";
import type { Rect } from "./units.ts";

/** Parts of a note that are not read: Obsidian's own buttons, metadata, footnote numbers. */
const SKIP = [
  "script", "style", "template", "noscript", "svg.svg-icon", "mjx-assistive-mml", ".katex-mathml",
  ".frontmatter-container", ".metadata-container", ".copy-code-button", ".collapse-indicator", ".heading-collapse-indicator",
  ".list-collapse-indicator", ".footnote-ref", ".footnote-backref", ".callout-icon", ".callout-fold", ".rf-ui", ".rf-overlay", ".markdown-embed-link", ".edit-block-button",
  // in books: footnote numbers and the page numbers of the printed edition
  "[epub\\:type~='noteref']", "[role~='doc-noteref']", "[epub\\:type~='pagebreak']", "[role~='doc-pagebreak']",
].join(",");

/** Things that get one stop in the pacing: they have no words to read. */
export const OBJECT_SELECTOR = "img, video, canvas, iframe, mjx-container, .math, .katex, svg:not(.svg-icon)";

export interface MapOptions {
  /** Pictures and equations get a stop when true. */
  stopOnObjects: boolean;
}

function isInline(display: string): boolean {
  return display.startsWith("inline") || display === "contents" || display.startsWith("ruby");
}

function isVisible(el: Element): boolean {
  const e = el as Element & { checkVisibility?: (o?: object) => boolean };
  if (e.checkVisibility) return e.checkVisibility({ visibilityProperty: true });
  return el.getClientRects().length > 0;
}

function blockKindOf(el: Element): BlockKind {
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) return "heading";
  if (tag === "LI") return "item";
  if (tag === "TD" || tag === "TH") return "cell";
  if (tag === "PRE") return "code";
  if (el.classList.contains("callout-title-inner")) return "heading";
  return "paragraph";
}

interface Piece {
  words: number[];
  portions: Portion[];
}

export class WordMap {
  /** The document the words are in: Obsidian's own, or the one inside a book's frame. */
  private doc: Document;

  constructor(doc: Document) {
    this.doc = doc;
  }

  words: WordInfo[] = [];
  private startNode: Node[] = [];
  private startOff: number[] = [];
  private endNode: Node[] = [];
  private endOff: number[] = [];
  private ranges = new Map<number, Range>();
  private pieces = new Map<Node, Piece>();
  private objectEls = new Map<Element, number>();

  get length(): number {
    return this.words.length;
  }

  /** The Range around word `i`. */
  rangeAt(i: number): Range {
    let r = this.ranges.get(i);
    if (r) return r;
    r = this.doc.createRange();
    if (this.words[i].kind === "object") r.selectNode(this.startNode[i]);
    else {
      r.setStart(this.startNode[i], this.startOff[i]);
      r.setEnd(this.endNode[i], this.endOff[i]);
    }
    if (this.ranges.size > 4000) this.ranges.clear();
    this.ranges.set(i, r);
    return r;
  }

  /** The rectangle of word `i` on screen (viewport coordinates). */
  rectAt(i: number): Rect {
    return wordRect(Array.from(this.rangeAt(i).getClientRects()));
  }

  /** Is the word still part of the page? (Obsidian may have re-drawn the section.) */
  isAttached(i: number): boolean {
    return this.startNode[i]?.isConnected ?? false;
  }

  /** Where word `i` begins: used to find it again after the page is rebuilt. */
  anchorOf(i: number): { node: Node; offset: number } | null {
    if (i < 0 || i >= this.words.length) return null;
    return { node: this.startNode[i], offset: this.startOff[i] };
  }

  /** The word at a place in the text (a node and an offset), or -1. */
  indexForPlace(node: Node, offset: number): number {
    const piece = this.pieces.get(node);
    return piece ? wordAtOffset(piece.portions, offset) : -1;
  }

  /** The word under a point on screen, or -1. */
  indexAtPoint(x: number, y: number): number {
    const doc = this.doc as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    let node: Node | null = null;
    let offset = 0;
    if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(x, y);
      if (r) {
        node = r.startContainer;
        offset = r.startOffset;
      }
    } else if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(x, y);
      if (p) {
        node = p.offsetNode;
        offset = p.offset;
      }
    }
    if (node) {
      const i = this.indexForPlace(node, offset);
      if (i >= 0 && this.nearWord(i, x, y)) return i;
    }
    const el = doc.elementFromPoint(x, y);
    const obj = el?.closest(OBJECT_SELECTOR);
    if (obj && this.objectEls.has(obj)) return this.objectEls.get(obj) as number;
    return -1;
  }

  /** A tap far from the word the browser picked (empty space beside a short line) is not a tap on that word. */
  private nearWord(i: number, x: number, y: number): boolean {
    const r = this.rangeAt(i).getClientRects();
    for (const b of Array.from(r)) {
      if (y >= b.top - 6 && y <= b.bottom + 6 && x >= b.left - 12 && x <= b.right + 12) return true;
    }
    return false;
  }

  /** Add one run of text. */
  addRun(nodes: Text[], kind: BlockKind) {
    const segs = nodes.map((n) => n.data);
    const tokens = tokenizeRun(segs);
    const infos = describeRun(tokens, kind);
    for (let k = 0; k < tokens.length; k++) {
      const t = tokens[k];
      const index = this.words.length;
      this.words.push(infos[k]);
      this.startNode.push(nodes[t.startSeg]);
      this.startOff.push(t.startOff);
      this.endNode.push(nodes[t.endSeg]);
      this.endOff.push(t.endOff);
      for (let s = t.startSeg; s <= t.endSeg; s++) {
        const node = nodes[s];
        let piece = this.pieces.get(node);
        if (!piece) this.pieces.set(node, (piece = { words: [], portions: [] }));
        const start = s === t.startSeg ? t.startOff : 0;
        const end = s === t.endSeg ? t.endOff : segs[s].length;
        piece.words.push(index);
        piece.portions.push({ word: index, start, end });
      }
    }
  }

  addObject(el: Element) {
    const index = this.words.length;
    this.words.push(objectWord());
    this.startNode.push(el);
    this.startOff.push(0);
    this.endNode.push(el);
    this.endOff.push(0);
    this.objectEls.set(el, index);
  }
}

/** Walk the rendered note under `root` and find its words. */
export function buildWordMap(root: HTMLElement, options: MapOptions): WordMap {
  const map = new WordMap(root.ownerDocument);
  const styleOf = (el: Element) => (root.ownerDocument.defaultView ?? window).getComputedStyle(el);
  const blockCache = new Map<Element, Element>();
  const visibleCache = new Map<Element, boolean>();
  let run: Text[] = [];
  let runBlock: Element | null = null;

  const flush = () => {
    if (run.length && runBlock) map.addRun(run, blockKindOf(runBlock));
    run = [];
    runBlock = null;
  };

  const blockOf = (el: Element): Element => {
    let found = blockCache.get(el);
    if (found) return found;
    let cur: Element | null = el;
    while (cur && cur !== root) {
      if (!isInline(styleOf(cur).display)) break;
      cur = cur.parentElement;
    }
    found = cur ?? root;
    blockCache.set(el, found);
    return found;
  };

  const visible = (el: Element): boolean => {
    let v = visibleCache.get(el);
    if (v === undefined) {
      v = isVisible(el);
      visibleCache.set(el, v);
    }
    return v;
  };

  const walk = (parent: Element) => {
    for (let n = parent.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === Node.TEXT_NODE) {
        const text = n as Text;
        if (!text.data.trim() && !run.length) continue;
        const block = blockOf(parent);
        if (!visible(block)) continue;
        if (block !== runBlock) {
          flush();
          runBlock = block;
        }
        run.push(text);
      } else if (n.nodeType === Node.ELEMENT_NODE) {
        const el = n as Element;
        if (el.matches(SKIP)) continue;
        if (el.tagName === "BR") {
          flush();
          continue;
        }
        if (el.matches(OBJECT_SELECTOR)) {
          flush();
          if (options.stopOnObjects && el.getClientRects().length && el.getBoundingClientRect().width > 6) map.addObject(el);
          continue;
        }
        if (!isInline(styleOf(el).display) && !visible(el)) continue;
        walk(el);
      }
    }
  };

  walk(root);
  flush();
  return map;
}
