import type { Theme } from "@/schema/document";
import type { PaginationResult } from "./paginate";

/**
 * Auto-fit proposes concrete, named adjustments that make the document fit its
 * target page count -- and lets the user pick. It never applies anything on its
 * own. "The tool silently shrank your document to 7pt" is exactly the failure
 * mode this design exists to avoid.
 *
 * Because the theme *scales* the source's own values rather than replacing
 * them, every candidate preserves the original's internal size relationships.
 * A document fitted from 3 pages to 2 still looks like the document it came
 * from, just tighter.
 */

export type StrategyId =
  | "balanced"
  | "spacing"
  | "leading"
  | "font"
  | "margins";

export interface AutoFitCandidate {
  id: StrategyId;
  label: string;
  description: string;
  theme: Theme;
  result: PaginationResult;
  fits: boolean;
  /** Rough fidelity penalty, 0 = untouched. Used to rank candidates. */
  cost: number;
}

/** Bounded ladders. Nothing here produces an unreadable or distorted page. */
const LADDERS = {
  fontScale: [0, -0.03, -0.06, -0.09, -0.12, -0.15, -0.18],
  lineHeightScale: [0, -0.04, -0.08, -0.12, -0.16, -0.2],
  spacingScale: [0, -0.15, -0.3, -0.45, -0.6, -0.75],
  marginMm: [0, -1.5, -3, -4.5, -6, -7.5],
};

const FLOOR = {
  fontScale: 0.78,
  lineHeightScale: 0.8,
  spacingScale: 0.1,
  marginMm: 8,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const step = (ladder: number[], i: number) => ladder[i] ?? ladder[ladder.length - 1];

function applyStep(base: Theme, id: StrategyId, i: number): Theme {
  const t = { ...base };

  const shrinkMargins = (delta: number) => {
    t.marginTopMm = clamp(base.marginTopMm + delta, FLOOR.marginMm, 40);
    t.marginBottomMm = clamp(base.marginBottomMm + delta, FLOOR.marginMm, 40);
    t.marginLeftMm = clamp(base.marginLeftMm + delta, FLOOR.marginMm, 40);
    t.marginRightMm = clamp(base.marginRightMm + delta, FLOOR.marginMm, 40);
  };

  switch (id) {
    case "font":
      t.fontScale = clamp(
        base.fontScale + step(LADDERS.fontScale, i),
        FLOOR.fontScale,
        1.6,
      );
      break;
    case "leading":
      t.lineHeightScale = clamp(
        base.lineHeightScale + step(LADDERS.lineHeightScale, i),
        FLOOR.lineHeightScale,
        1.6,
      );
      break;
    case "spacing":
      t.spacingScale = clamp(
        base.spacingScale + step(LADDERS.spacingScale, i),
        FLOOR.spacingScale,
        2.5,
      );
      break;
    case "margins":
      shrinkMargins(step(LADDERS.marginMm, i));
      break;
    case "balanced": {
      // Spread the reduction so no single dimension degrades enough to be
      // noticeable against the original.
      const half = Math.ceil(i / 2);
      t.fontScale = clamp(
        base.fontScale + step(LADDERS.fontScale, half),
        FLOOR.fontScale,
        1.6,
      );
      t.lineHeightScale = clamp(
        base.lineHeightScale + step(LADDERS.lineHeightScale, half),
        FLOOR.lineHeightScale,
        1.6,
      );
      t.spacingScale = clamp(
        base.spacingScale + step(LADDERS.spacingScale, i),
        FLOOR.spacingScale,
        2.5,
      );
      shrinkMargins(step(LADDERS.marginMm, Math.min(half, 2)));
      break;
    }
  }
  return t;
}

/** How far a candidate strays from the source's appearance. */
function cost(base: Theme, t: Theme): number {
  return (
    (base.fontScale - t.fontScale) * 100 +
    (base.lineHeightScale - t.lineHeightScale) * 60 +
    (base.spacingScale - t.spacingScale) * 12 +
    (base.marginLeftMm - t.marginLeftMm) * 2
  );
}

const LABELS: Record<StrategyId, { label: string; description: string }> = {
  balanced: {
    label: "Balanced",
    description: "Small reductions across type size, leading and spacing",
  },
  spacing: {
    label: "Tighter spacing",
    description: "Close the gaps between paragraphs only",
  },
  leading: {
    label: "Tighter leading",
    description: "Reduce the space between lines only",
  },
  font: { label: "Smaller type", description: "Scale all text down together" },
  margins: {
    label: "Narrower margins",
    description: "Reclaim space from the page edges only",
  },
};

const STEPS = 6;
const ORDER: StrategyId[] = [
  "balanced",
  "spacing",
  "leading",
  "margins",
  "font",
];

/**
 * Walks each strategy's ladder until it fits, keeps the cheapest fitting step
 * per strategy, and ranks by how little it disturbs the original.
 *
 * `evaluate` is injected rather than imported so this stays a pure search over
 * a bounded space -- unit-testable with a synthetic evaluator.
 */
export function findAutoFitCandidates(
  base: Theme,
  targetPages: number,
  evaluate: (theme: Theme) => PaginationResult,
  accepts: (result: PaginationResult) => boolean = (result) =>
    result.pageCount <= targetPages,
): AutoFitCandidate[] {
  const out: AutoFitCandidate[] = [];

  for (const id of ORDER) {
    for (let i = 1; i <= STEPS; i++) {
      const theme = applyStep(base, id, i);
      const result = evaluate(theme);
      const fits = accepts(result);

      if (fits) {
        out.push({ id, ...LABELS[id], theme, result, fits, cost: cost(base, theme) });
        break;
      }
      if (i === STEPS) {
        // Exhausted the ladder without fitting: report the best effort so the
        // UI can say "this alone is not enough" rather than staying silent.
        out.push({
          id,
          ...LABELS[id],
          theme,
          result,
          fits: false,
          cost: cost(base, theme),
        });
      }
    }
  }

  return out.sort((a, b) =>
    a.fits === b.fits ? a.cost - b.cost : a.fits ? -1 : 1,
  );
}

export interface TrimSuggestion {
  atomId: string;
  text: string;
  height: number;
  pageIndex: number;
}

/**
 * Content-side suggestions: the longest blocks in the overflowing region are
 * the cheapest thing for a human to shorten. We surface them; we never edit.
 */
export function findTrimSuggestions(
  result: PaginationResult,
  atomText: (atomId: string) => string | null,
  targetPages: number,
  limit = 6,
): TrimSuggestion[] {
  const out: TrimSuggestion[] = [];
  for (const page of result.pages) {
    if (page.index < targetPages - 1) continue;
    for (const p of page.placements) {
      const text = atomText(p.atomId);
      if (!text || text.trim().length < 40) continue;
      out.push({
        atomId: p.atomId,
        text,
        height: p.height,
        pageIndex: page.index,
      });
    }
  }
  return out.sort((a, b) => b.height - a.height).slice(0, limit);
}
