import { describe, expect, it } from "vitest";
import { Block, PdfDoc, Theme } from "@/schema/document";
import { compileAtoms } from "./atoms";
import { gapBetween } from "@/render/BlockView";

/**
 * Vertical spacing between blocks. Both neighbours can claim the same physical
 * gap, so how those claims resolve is the thing worth pinning down.
 */

const PX_PER_PT = 96 / 72;

const block = (
  id: string,
  style: Partial<ReturnType<typeof Block.parse>["style"]> = {},
  over: Partial<ReturnType<typeof Block.parse>> = {},
) =>
  Block.parse({
    id,
    type: "paragraph",
    runs: [{ text: id }],
    style: { ...style },
    ...over,
  });

const doc = (blocks: ReturnType<typeof Block.parse>[], theme = {}) =>
  PdfDoc.parse({ id: "d", blocks, theme });

const theme = (over: Partial<ReturnType<typeof Theme.parse>> = {}) =>
  Theme.parse({ ...over });

describe("gapBetween", () => {
  it("is zero for the first block, which has no neighbour above", () => {
    expect(gapBetween(undefined, block("a", { spaceBeforePt: 20 }), theme())).toBe(
      0,
    );
  });

  it("uses the following block's space-above", () => {
    const gap = gapBetween(block("a"), block("b", { spaceBeforePt: 12 }), theme());
    expect(gap).toBeCloseTo(12 * PX_PER_PT, 5);
  });

  it("uses the preceding block's space-below", () => {
    const gap = gapBetween(
      block("a", { spaceAfterPt: 12 }),
      block("b"),
      theme(),
    );
    expect(gap).toBeCloseTo(12 * PX_PER_PT, 5);
  });

  it("takes the larger of the two claims rather than summing them", () => {
    // Summing would double the gap, and would make it depend on which of the
    // two neighbours the user happened to edit.
    const gap = gapBetween(
      block("a", { spaceAfterPt: 10 }),
      block("b", { spaceBeforePt: 16 }),
      theme(),
    );
    expect(gap).toBeCloseTo(16 * PX_PER_PT, 5);
  });

  it("scales with the theme's spacing control", () => {
    const gap = gapBetween(
      block("a"),
      block("b", { spaceBeforePt: 10 }),
      theme({ spacingScale: 0.5 }),
    );
    expect(gap).toBeCloseTo(5 * PX_PER_PT, 5);
  });

  it("collapses to zero at zero spacing scale", () => {
    expect(
      gapBetween(
        block("a", { spaceAfterPt: 40 }),
        block("b", { spaceBeforePt: 40 }),
        theme({ spacingScale: 0 }),
      ),
    ).toBe(0);
  });
});

describe("compileAtoms", () => {
  it("gives the first atom no gap above", () => {
    const d = doc([
      block("a", { spaceBeforePt: 30 }),
      block("b", { spaceBeforePt: 10 }),
    ]);
    const atoms = compileAtoms(d, d.theme);
    expect(atoms[0].gapBefore).toBe(0);
    expect(atoms[1].gapBefore).toBeCloseTo(10 * PX_PER_PT, 5);
  });

  it("resolves each gap against the visible neighbour, skipping hidden blocks", () => {
    // Hiding a block must not strand its spacing or leave a hole behind.
    const d = doc([
      block("a", { spaceAfterPt: 4 }),
      block("hidden", { spaceAfterPt: 40 }, { hidden: true }),
      block("c", { spaceBeforePt: 8 }),
    ]);
    const atoms = compileAtoms(d, d.theme);

    expect(atoms.map((x) => x.id)).toEqual(["a", "c"]);
    // c's gap resolves against a (4pt) and its own 8pt, not the hidden 40pt.
    expect(atoms[1].gapBefore).toBeCloseTo(8 * PX_PER_PT, 5);
  });

  it("marks headings as keep-with-next so they cannot be stranded", () => {
    const d = doc([
      block("h", {}, { type: "heading" }),
      block("p"),
    ]);
    const atoms = compileAtoms(d, d.theme);
    expect(atoms[0].keepWithNext).toBe(1);
    expect(atoms[1].keepWithNext).toBe(0);
  });

  it("does not keep-with-next a heading that ends the document", () => {
    const d = doc([block("h", {}, { type: "heading" })]);
    expect(compileAtoms(d, d.theme)[0].keepWithNext).toBe(0);
  });

  it("allows only paragraphs to split across pages", () => {
    const d = doc([
      block("p", {}, { type: "paragraph" }),
      block("h", {}, { type: "heading" }),
      block("l", {}, { type: "list-item" }),
    ]);
    const atoms = compileAtoms(d, d.theme);
    expect(atoms.map((a) => a.breakable)).toEqual([true, false, false]);
  });
});
