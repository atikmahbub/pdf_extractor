import { describe, expect, it } from "vitest";
import type { Atom } from "./atoms";
import type { Block } from "@/schema/document";
import { buildAtomPageIndex, paginate, type HeightMap } from "./paginate";

/**
 * Synthetic heights, no DOM. Every break rule the engine promises is asserted
 * here, so a regression in pagination fails in CI rather than in a download.
 */

const stubBlock = (id: string): Block => ({
  id,
  type: "paragraph",
  runs: [{ text: id, bold: false, italic: false, sizeRatio: 1 }],
  style: {
    fontSizePt: 11,
    fontFamily: "serif",
    fontWeight: 400,
    italic: false,
    color: "#111827",
    align: "left",
    indentMm: 0,
    spaceBeforePt: 0,
    spaceAfterPt: 0,
    lineHeight: 1.35,
    tabStops: [],
  },
  hidden: false,
  sourcePage: 0,
});

const atom = (over: Partial<Atom> & { id: string }): Atom => ({
  kind: "paragraph",
  keepWithNext: 0,
  breakable: false,
  minLinesBefore: 0,
  minLinesAfter: 0,
  gapBefore: 0,
  block: stubBlock(over.id),
  ...over,
});

const heights = (spec: Record<string, [number, number?, number?]>): HeightMap =>
  Object.fromEntries(
    Object.entries(spec).map(([id, [h, lh, lc]]) => [
      id,
      { height: h, lineHeight: lh ?? h, lineCount: lc ?? 1 },
    ]),
  );

const opts = (contentHeight: number, targetPages = 2) => ({
  contentHeight,
  targetPages,
  bodyLineHeight: 10,
});

describe("paginate", () => {
  it("packs atoms onto one page while they fit", () => {
    const atoms = [atom({ id: "a" }), atom({ id: "b" }), atom({ id: "c" })];
    const r = paginate(atoms, heights({ a: [30], b: [30], c: [30] }), opts(100));

    expect(r.pageCount).toBe(1);
    expect(r.pages[0].placements.map((p) => p.atomId)).toEqual(["a", "b", "c"]);
    expect(r.pages[0].used).toBe(90);
    expect(r.pages[0].free).toBe(10);
  });

  it("starts a new page when the next atom does not fit", () => {
    const atoms = [atom({ id: "a" }), atom({ id: "b" })];
    const r = paginate(atoms, heights({ a: [60], b: [60] }), opts(100));

    expect(r.pageCount).toBe(2);
    expect(buildAtomPageIndex(r)).toEqual({ a: 0, b: 1 });
  });

  it("preserves an authored source-page boundary even when content could pull up", () => {
    const first = atom({ id: "experience" });
    const skills = atom({ id: "skills" });
    skills.block = { ...skills.block, sourcePage: 1 };
    const r = paginate(
      [first, skills],
      heights({ experience: [30], skills: [20] }),
      opts(100),
    );

    expect(buildAtomPageIndex(r)).toEqual({ experience: 0, skills: 1 });
    expect(r.pageCount).toBe(2);
  });

  it("drops the leading gap when an atom lands at the top of a page", () => {
    const atoms = [atom({ id: "a" }), atom({ id: "b", gapBefore: 20 })];
    const r = paginate(atoms, heights({ a: [90], b: [50] }), opts(100));

    // b would need 20 + 50 on page 0 (only 10 free), so it moves and its gap
    // is discarded rather than indenting the top of page 1.
    expect(r.pages[1].placements[0]).toMatchObject({
      atomId: "b",
      gapBefore: 0,
    });
    expect(r.pages[1].used).toBe(50);
  });

  it("counts gaps toward consumed height between atoms on the same page", () => {
    const atoms = [atom({ id: "a" }), atom({ id: "b", gapBefore: 15 })];
    const r = paginate(atoms, heights({ a: [30], b: [30] }), opts(100));

    expect(r.pageCount).toBe(1);
    expect(r.pages[0].used).toBe(75);
  });

  describe("keep-with-next", () => {
    it("moves a heading rather than stranding it at the page foot", () => {
      const atoms = [
        atom({ id: "filler" }),
        atom({ id: "hdr", kind: "heading", keepWithNext: 2 }),
        atom({ id: "b1" }),
        atom({ id: "b2" }),
      ];
      const r = paginate(
        atoms,
        heights({ filler: [60], hdr: [20], b1: [20], b2: [20] }),
        opts(100),
      );

      // The header alone would fit in the 40px left on page 0, but it must
      // bring b1 and b2 with it (60px total), so the whole run moves.
      expect(buildAtomPageIndex(r)).toEqual({
        filler: 0,
        hdr: 1,
        b1: 1,
        b2: 1,
      });
    });

    it("resolves keep chains transitively", () => {
      // hdr keeps 1 (a subheading), which itself keeps 1 (the first paragraph).
      const atoms = [
        atom({ id: "filler" }),
        atom({ id: "hdr", kind: "heading", keepWithNext: 1 }),
        atom({ id: "eh", kind: "heading", keepWithNext: 1 }),
        atom({ id: "b1" }),
      ];
      const r = paginate(
        atoms,
        heights({ filler: [60], hdr: [15], b1: [15], eh: [15] }),
        opts(100),
      );

      expect(buildAtomPageIndex(r)).toEqual({ filler: 0, hdr: 1, eh: 1, b1: 1 });
    });

    it("keeps the group together when it does fit", () => {
      const atoms = [
        atom({ id: "hdr", kind: "heading", keepWithNext: 2 }),
        atom({ id: "b1" }),
        atom({ id: "b2" }),
      ];
      const r = paginate(
        atoms,
        heights({ hdr: [20], b1: [20], b2: [20] }),
        opts(100),
      );
      expect(r.pageCount).toBe(1);
    });
  });

  describe("splitting", () => {
    it("splits a breakable paragraph at a line boundary", () => {
      const atoms = [
        atom({ id: "a" }),
        atom({
          id: "para",
          kind: "paragraph",
          breakable: true,
          minLinesBefore: 2,
          minLinesAfter: 2,
        }),
      ];
      const r = paginate(
        atoms,
        heights({ a: [50], para: [100, 10, 10] }),
        opts(100),
      );

      expect(r.pageCount).toBe(2);
      expect(r.pages[0].placements[1]).toMatchObject({
        atomId: "para",
        lineRange: [0, 5],
        height: 50,
      });
      expect(r.pages[1].placements[0]).toMatchObject({
        atomId: "para",
        lineRange: [5, 10],
        height: 50,
      });
    });

    it("refuses a split that would orphan fewer than minLinesBefore", () => {
      const atoms = [
        atom({ id: "a" }),
        atom({
          id: "para",
          kind: "paragraph",
          breakable: true,
          minLinesBefore: 3,
          minLinesAfter: 2,
        }),
      ];
      // Only 20px (2 lines) free, but 3 lines must stay behind -> move it whole.
      const r = paginate(
        atoms,
        heights({ a: [80], para: [60, 10, 6] }),
        opts(100),
      );

      expect(buildAtomPageIndex(r)).toEqual({ a: 0, para: 1 });
      expect(r.pages[1].placements[0].lineRange).toBeUndefined();
    });

    it("never splits an atom marked unbreakable", () => {
      const atoms = [atom({ id: "a" }), atom({ id: "b" })];
      const r = paginate(
        atoms,
        heights({ a: [80], b: [40, 10, 4] }),
        opts(100),
      );

      expect(buildAtomPageIndex(r)).toEqual({ a: 0, b: 1 });
      expect(r.pages[1].placements[0].lineRange).toBeUndefined();
    });

    it("splits a paragraph across three pages when needed", () => {
      const atoms = [
        atom({
          id: "para",
          kind: "paragraph",
          breakable: true,
          minLinesBefore: 1,
          minLinesAfter: 1,
        }),
      ];
      const r = paginate(atoms, heights({ para: [250, 10, 25] }), opts(100));

      expect(r.pageCount).toBe(3);
      expect(r.pages.map((p) => p.placements[0].lineRange)).toEqual([
        [0, 10],
        [10, 20],
        [20, 25],
      ]);
    });
  });

  describe("termination", () => {
    it("force-places an atom taller than a whole page instead of looping", () => {
      const atoms = [atom({ id: "huge" }), atom({ id: "after" })];
      const r = paginate(
        atoms,
        heights({ huge: [250], after: [20] }),
        opts(100),
      );

      expect(r.oversizedAtomIds).toEqual(["huge"]);
      expect(r.pages[0].placements[0].oversized).toBe(true);
      expect(buildAtomPageIndex(r)).toEqual({ huge: 0, after: 1 });
    });

    it("ignores unmeasured atoms rather than crashing", () => {
      const atoms = [atom({ id: "a" }), atom({ id: "ghost" })];
      const r = paginate(atoms, heights({ a: [20] }), opts(100));

      expect(r.pageCount).toBe(1);
      expect(r.pages[0].placements.map((p) => p.atomId)).toEqual(["a"]);
    });

    it("returns a single empty page for an empty document", () => {
      const r = paginate([], {}, opts(100));
      expect(r.pageCount).toBe(1);
      expect(r.pages[0].placements).toEqual([]);
    });
  });

  describe("overflow reporting", () => {
    it("reports zero overflow when the document fits the target", () => {
      const atoms = [atom({ id: "a" }), atom({ id: "b" })];
      const r = paginate(atoms, heights({ a: [80], b: [80] }), opts(100, 2));

      expect(r.pageCount).toBe(2);
      expect(r.overflowPx).toBe(0);
      expect(r.overflowLines).toBe(0);
    });

    it("quantifies overflow in pixels and body lines", () => {
      const atoms = ["a", "b", "c"].map((id) => atom({ id }));
      const r = paginate(
        atoms,
        heights({ a: [80], b: [80], c: [35] }),
        opts(100, 2),
      );

      expect(r.pageCount).toBe(3);
      expect(r.overflowPx).toBe(35);
      // bodyLineHeight is 10 -> 3.5 lines, reported as 4.
      expect(r.overflowLines).toBe(4);
    });

    it("sums overflow across every page beyond the target", () => {
      const atoms = ["a", "b", "c", "d"].map((id) => atom({ id }));
      const r = paginate(
        atoms,
        heights({ a: [90], b: [90], c: [90], d: [90] }),
        opts(100, 2),
      );

      expect(r.pageCount).toBe(4);
      expect(r.overflowPx).toBe(180);
    });
  });
});
