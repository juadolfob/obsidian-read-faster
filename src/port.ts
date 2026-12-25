// EPUB File Reader's side of the agreement, as Read Faster sees it (the reader's PACER.md describes it).
// Copied, not imported: the two plugins are separate and either can be installed alone.
import type { ItemView } from "obsidian";

export interface PacerPort {
  readonly version: number;
  readonly doc: Document | null;
  readonly paged: boolean;
  readonly page: number;
  readonly busy: boolean;
  readonly dock: HTMLElement;
  pageOf(rect: DOMRectReadOnly): number;
  goPage(page: number): void;
  nextChapter(): Promise<boolean>;
  onChange(fn: (what: "chapter" | "layout" | "moved") => void): () => void;
  addButton(icon: string, label: string, run: () => void): () => void;
  setPacing(on: boolean): void;
}

/** The port of a view that shows a book, if it has one we understand. */
export function portOf(view: unknown): PacerPort | null {
  const port = (view as (ItemView & { pacerPort?: Partial<PacerPort> }) | null)?.pacerPort;
  return port && port.version === 1 && typeof port.onChange === "function" && port.dock ? (port as PacerPort) : null;
}
