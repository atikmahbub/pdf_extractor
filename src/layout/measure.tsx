"use client";

import { useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Atom } from "./atoms";
import type { HeightMap, MeasuredAtom } from "./paginate";
import type { Theme } from "@/schema/document";
import { BlockView } from "@/render/BlockView";

/**
 * Measures the real laid-out height of every atom at the exact page content
 * width, in a hidden container at scale 1.
 *
 * Measurement deliberately does *not* go through the React reconciler. It
 * renders the same BlockView component to static markup and injects it, so the
 * DOM exists in the same synchronous tick and can be read immediately. Going
 * via a React root requires `flushSync`, which React refuses to honour from
 * render or an effect -- the measurement then commits a tick late, every atom
 * reads as unmeasured, and the document silently paginates to a single empty
 * page. BlockView is purely presentational with inline styles, so its static
 * markup is identical to what the canvas renders.
 *
 * Three further rules keep the numbers honest:
 *  1. Nothing is measured before `document.fonts.ready`. Measuring against
 *     fallback metrics and reflowing afterwards is the nastiest pagination bug
 *     there is -- breaks land, then silently move.
 *  2. The container is never inside a CSS transform, so a measured rect is
 *     always in real page px regardless of screen zoom.
 *  3. Heights cache on content+theme identity, so an edit re-measures one
 *     block rather than the whole document.
 */

export interface MeasureRequest {
  atoms: Atom[];
  theme: Theme;
  contentWidth: number;
}

function stableHash(value: unknown): string {
  const json = JSON.stringify(value) ?? "";
  let h = 5381;
  for (let i = 0; i < json.length; i++) h = ((h << 5) + h + json.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * Only the theme properties that can change a laid-out height. Colour must not
 * bust the cache -- that would re-measure the entire document on every drag of
 * a colour picker, for zero layout difference.
 */
export function themeKeyOf(theme: Theme): string {
  return stableHash([
    theme.fontScale,
    theme.lineHeightScale,
    theme.letterSpacingEm,
    theme.fontOverride,
    // Weight changes glyph advance widths, and alignment changes where lines
    // wrap -- both move measured heights, so both must bust the cache.
    theme.weightDelta,
    theme.alignOverride,
  ]);
}

const cacheKey = (atom: Atom, themeKey: string, width: number) =>
  `${atom.id}|${themeKey}|${Math.round(width)}|${stableHash(atom.block)}`;

export class Measurer {
  private host: HTMLDivElement;
  private cache = new Map<string, MeasuredAtom>();

  constructor() {
    this.host = document.createElement("div");
    Object.assign(this.host.style, {
      position: "fixed",
      top: "0",
      left: "-10000px",
      // `visibility: hidden` rather than `display: none`: a display-none
      // subtree has no layout at all and would measure as zero.
      visibility: "hidden",
      pointerEvents: "none",
      // Deliberately no `size` containment -- that would decouple the host box
      // from its contents and every child would measure against zero height.
      contain: "layout style",
      zIndex: "-1",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(this.host);
  }

  dispose() {
    this.host.remove();
    this.cache.clear();
  }

  measure({ atoms, theme, contentWidth }: MeasureRequest): HeightMap {
    const tk = themeKeyOf(theme);
    const keys = atoms.map((a) => cacheKey(a, tk, contentWidth));
    const missing = atoms.filter((_, i) => !this.cache.has(keys[i]));

    if (missing.length > 0) {
      this.host.innerHTML = renderToStaticMarkup(
        <div
          data-measure-root
          style={{ width: contentWidth, position: "absolute" }}
        >
          {missing.map((atom) => (
            <div key={atom.id} data-atom-id={atom.id}>
              <BlockView block={atom.block} theme={theme} />
            </div>
          ))}
        </div>,
      );

      for (const atom of missing) {
        const el = this.host.querySelector<HTMLElement>(
          `[data-atom-id="${cssEscape(atom.id)}"]`,
        );
        if (!el) continue;
        this.cache.set(cacheKey(atom, tk, contentWidth), measureElement(el));
      }
    }

    const out: HeightMap = {};
    atoms.forEach((atom, i) => {
      const m = this.cache.get(keys[i]);
      if (m) out[atom.id] = m;
    });
    return out;
  }
}

/**
 * Line count comes from client rects rather than `height / lineHeight`, because
 * a block containing mixed run sizes has no single line height. Rects give the
 * true number of line boxes, which is what a page split needs.
 */
function measureElement(el: HTMLElement): MeasuredAtom {
  const height = el.getBoundingClientRect().height;

  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = Array.from(range.getClientRects()).filter((r) => r.height > 0);

  const rows: number[] = [];
  for (const r of rects) {
    const top = Math.round(r.top * 2) / 2;
    if (!rows.some((t) => Math.abs(t - top) < 1)) rows.push(top);
  }
  const lineCount = Math.max(1, rows.length);

  return { height, lineHeight: height / lineCount, lineCount };
}

function cssEscape(value: string): string {
  return typeof CSS !== "undefined" && CSS.escape
    ? CSS.escape(value)
    : value.replace(/["\\]/g, "\\$&");
}

/** Resolves once webfonts are loaded; blocks the first measurement pass. */
export function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    document.fonts.ready.then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

export function useMeasurer(): Measurer | null {
  const ref = useRef<Measurer | null>(null);
  const [, force] = useState(0);
  useEffect(() => {
    ref.current = new Measurer();
    force((n) => n + 1);
    return () => {
      ref.current?.dispose();
      ref.current = null;
    };
  }, []);
  return ref.current;
}
