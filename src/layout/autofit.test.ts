import { describe, expect, it } from "vitest";
import { Theme } from "@/schema/document";
import { findAutoFitCandidates, findTrimSuggestions } from "./autofit";
import type { PaginationResult } from "./paginate";

const base = Theme.parse({});

/**
 * A synthetic evaluator: total document height is a simple function of the
 * theme, so the search can be exercised without a DOM.
 */
const evaluatorFor =
  (baseHeight: number, pageHeight = 1000) =>
  (t: Theme): PaginationResult => {
    const h =
      baseHeight *
        (t.fontScale / base.fontScale) *
        (t.lineHeightScale / base.lineHeightScale) -
      (base.spacingScale - t.spacingScale) * 260;
    const avail =
      pageHeight +
      (base.marginTopMm - t.marginTopMm) * 8 +
      (base.marginBottomMm - t.marginBottomMm) * 8;
    return {
      pages: [],
      pageCount: Math.max(1, Math.ceil(h / avail)),
      overflowPx: Math.max(0, h - avail * 2),
      overflowLines: 0,
      oversizedAtomIds: [],
    };
  };

describe("findAutoFitCandidates", () => {
  it("returns fitting candidates ranked by least disturbance", () => {
    const cands = findAutoFitCandidates(base, 2, evaluatorFor(2150));
    expect(cands.some((c) => c.fits)).toBe(true);

    const fitting = cands.filter((c) => c.fits);
    for (let i = 1; i < fitting.length; i++) {
      expect(fitting[i].cost).toBeGreaterThanOrEqual(fitting[i - 1].cost);
    }
    expect(cands[0].fits).toBe(true);
  });

  it("never proposes a theme outside the legibility floors", () => {
    // A wildly overflowing document must still be refused rather than
    // shrunk to fit at any cost.
    for (const c of findAutoFitCandidates(base, 2, evaluatorFor(40_000))) {
      expect(c.theme.fontScale).toBeGreaterThanOrEqual(0.78);
      expect(c.theme.lineHeightScale).toBeGreaterThanOrEqual(0.8);
      expect(c.theme.marginTopMm).toBeGreaterThanOrEqual(8);
      expect(c.theme.marginLeftMm).toBeGreaterThanOrEqual(8);
    }
  });

  it("reports non-fitting best efforts rather than staying silent", () => {
    const cands = findAutoFitCandidates(base, 2, evaluatorFor(40_000));
    expect(cands.every((c) => !c.fits)).toBe(true);
    expect(cands.map((c) => c.id).sort()).toEqual([
      "balanced",
      "font",
      "leading",
      "margins",
      "spacing",
    ]);
  });

  it("produces no NaN anywhere in a candidate theme", () => {
    for (const c of findAutoFitCandidates(base, 2, evaluatorFor(40_000))) {
      for (const [k, v] of Object.entries(c.theme)) {
        if (typeof v === "number") {
          expect(Number.isFinite(v), `${c.id}.${k}`).toBe(true);
        }
      }
    }
  });

  it("leaves the base theme untouched", () => {
    const snapshot = JSON.stringify(base);
    findAutoFitCandidates(base, 2, evaluatorFor(2150));
    expect(JSON.stringify(base)).toBe(snapshot);
  });

  it("returns an already-fitting document at minimal cost", () => {
    const cands = findAutoFitCandidates(base, 3, evaluatorFor(1500));
    expect(cands[0].fits).toBe(true);
    // Nothing needed to change much, so the cheapest option is nearly free.
    expect(cands[0].cost).toBeLessThan(12);
  });

  it("can fit against a stricter fidelity condition than total page count", () => {
    const candidates = findAutoFitCandidates(
      base,
      2,
      evaluatorFor(1100),
      (result) => result.pageCount === 1,
    );

    expect(candidates.some((candidate) => candidate.fits)).toBe(true);
    expect(
      candidates.filter((candidate) => candidate.fits).every(
        (candidate) => candidate.result.pageCount === 1,
      ),
    ).toBe(true);
  });
});

describe("findTrimSuggestions", () => {
  const long = "x".repeat(60);
  const result = {
    pages: [
      { index: 0, placements: [{ atomId: "a", gapBefore: 0, height: 40 }], used: 40, free: 0 },
      {
        index: 1,
        placements: [
          { atomId: "b", gapBefore: 0, height: 90 },
          { atomId: "c", gapBefore: 0, height: 20 },
        ],
        used: 110,
        free: 0,
      },
      { index: 2, placements: [{ atomId: "d", gapBefore: 0, height: 60 }], used: 60, free: 0 },
    ],
    pageCount: 3,
    overflowPx: 60,
    overflowLines: 4,
    oversizedAtomIds: [],
  } satisfies PaginationResult;

  it("surfaces the tallest blocks at and after the last wanted page", () => {
    const s = findTrimSuggestions(result, () => long, 2);
    expect(s.map((x) => x.atomId)).toEqual(["b", "d", "c"]);
  });

  it("ignores pages well before the overflow point", () => {
    const s = findTrimSuggestions(result, () => long, 2);
    expect(s.some((x) => x.atomId === "a")).toBe(false);
  });

  it("skips blocks too short to be worth trimming", () => {
    const s = findTrimSuggestions(result, (id) => (id === "b" ? "tiny" : long), 2);
    expect(s.map((x) => x.atomId)).toEqual(["d", "c"]);
  });
});
