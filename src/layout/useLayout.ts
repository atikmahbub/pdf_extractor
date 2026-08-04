"use client";

import { useCallback, useEffect, useState } from "react";
import { compileAtoms, type Atom } from "./atoms";
import { bodyLineHeightPx, computePageBox, type PageBox } from "./geometry";
import { useFontsReady, useMeasurer } from "./measure";
import { paginate, type PaginationResult } from "./paginate";
import type { PdfDoc, Theme } from "@/schema/document";

export interface DocLayout {
  atoms: Atom[];
  pagination: PaginationResult;
  pageBox: PageBox;
}

export interface LayoutResult {
  layout: DocLayout | null;
  ready: boolean;
  /**
   * Re-measures and re-paginates under a hypothetical theme without touching
   * the document. Auto-fit drives its search through this; the measurement
   * cache keys on theme, so re-evaluating a candidate is cheap.
   *
   * Safe to call only from effects and event handlers, never during render --
   * it writes to the DOM synchronously in order to measure.
   */
  evaluate: ((theme: Theme) => DocLayout) | null;
}

export function useLayout(doc: PdfDoc): LayoutResult {
  const fontsReady = useFontsReady();
  const measurer = useMeasurer();
  const [layout, setLayout] = useState<DocLayout | null>(null);

  const compute = useCallback(
    (theme: Theme): DocLayout => {
      if (!measurer) throw new Error("measurer not ready");
      const pageBox = computePageBox(doc, theme);
      const atoms = compileAtoms(doc, theme);
      const heights = measurer.measure({
        atoms,
        theme,
        contentWidth: pageBox.contentWidth,
      });
      return {
        atoms,
        pageBox,
        pagination: paginate(atoms, heights, {
          contentHeight: pageBox.contentHeight,
          targetPages: doc.targetPages,
          bodyLineHeight: bodyLineHeightPx(doc, theme),
        }),
      };
    },
    [doc, measurer],
  );

  /**
   * Measurement must happen after commit, not during render: it writes atoms
   * into a hidden container and reads their geometry back in the same tick.
   * React ignores a synchronous flush issued mid-render, so doing this in a
   * `useMemo` silently yields zero heights for every atom.
   */
  useEffect(() => {
    if (!fontsReady || !measurer) return;
    setLayout(compute(doc.theme));
  }, [compute, doc.theme, fontsReady, measurer]);

  return {
    layout,
    ready: fontsReady && !!measurer,
    evaluate: fontsReady && measurer ? compute : null,
  };
}
