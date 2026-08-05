import { describe, expect, it } from "vitest";
import { Block, Theme } from "@/schema/document";
import {
  headerDividerDecoration,
  resolvedAlign,
  resolvedWeight,
  snapWeight,
} from "./BlockView";

/**
 * Weight and alignment each exist at two levels -- measured per block, and
 * optionally overridden globally -- so the precedence between them is the thing
 * worth pinning down.
 */

const block = (over: Partial<ReturnType<typeof Block.parse>["style"]> = {}) =>
  Block.parse({
    id: "b1",
    type: "paragraph",
    runs: [{ text: "hello" }],
    style: { ...over },
  });

const theme = (over: Partial<ReturnType<typeof Theme.parse>> = {}) =>
  Theme.parse({ ...over });

describe("snapWeight", () => {
  it("snaps to a weight the curated fonts actually ship", () => {
    // Synthetic emboldening renders differently between browsers and print.
    expect(snapWeight(400)).toBe(400);
    expect(snapWeight(520)).toBe(500);
    expect(snapWeight(650)).toBe(600);
    expect(snapWeight(900)).toBe(700);
    expect(snapWeight(100)).toBe(400);
  });
});

describe("resolvedWeight", () => {
  it("uses the block's own weight when the theme is neutral", () => {
    expect(resolvedWeight(block({ fontWeight: 700 }), theme())).toBe(700);
    expect(resolvedWeight(block({ fontWeight: 400 }), theme())).toBe(400);
  });

  it("shifts every block by the theme delta, preserving the hierarchy", () => {
    const t = theme({ weightDelta: 100 });
    // The 300-unit gap between body and heading survives the shift.
    expect(resolvedWeight(block({ fontWeight: 400 }), t)).toBe(500);
    expect(resolvedWeight(block({ fontWeight: 600 }), t)).toBe(700);
  });

  it("shifts downward too", () => {
    expect(
      resolvedWeight(block({ fontWeight: 700 }), theme({ weightDelta: -100 })),
    ).toBe(600);
  });

  it("clamps to the available range rather than overflowing", () => {
    expect(
      resolvedWeight(block({ fontWeight: 700 }), theme({ weightDelta: 300 })),
    ).toBe(700);
    expect(
      resolvedWeight(block({ fontWeight: 400 }), theme({ weightDelta: -300 })),
    ).toBe(400);
  });
});

describe("resolvedAlign", () => {
  it("keeps each block's measured alignment by default", () => {
    expect(resolvedAlign(block({ align: "center" }), theme())).toBe("center");
    expect(resolvedAlign(block({ align: "justify" }), theme())).toBe("justify");
  });

  it("lets a global override win over the source alignment", () => {
    const t = theme({ alignOverride: "left" });
    expect(resolvedAlign(block({ align: "center" }), t)).toBe("left");
    expect(resolvedAlign(block({ align: "justify" }), t)).toBe("left");
  });

  it("returns to per-block alignment when the override is cleared", () => {
    const t = theme({ alignOverride: null });
    expect(resolvedAlign(block({ align: "right" }), t)).toBe("right");
  });
});

describe("headerDividerDecoration", () => {
  it("reconstructs the first-page résumé rule even when the tagline imports as a paragraph", () => {
    const tagline = Block.parse({
      id: "tagline",
      type: "paragraph",
      sourcePage: 0,
      runs: [
        {
          text: "Full-Stack Engineer • React & Next.js • AI Agent Development • Web3",
        },
      ],
      style: { fontSizePt: 11, color: "#2e75b6" },
    });

    expect(headerDividerDecoration(tagline, "#2e75b6")).toMatchObject({
      borderBottom: "1.5px solid #2e75b6",
    });
  });

  it("does not add a résumé rule to an ordinary later-page bullet line", () => {
    const later = Block.parse({
      id: "later",
      type: "paragraph",
      sourcePage: 1,
      runs: [{ text: "Architecture • Delivery • Technical leadership" }],
      style: { fontSizePt: 11 },
    });

    expect(headerDividerDecoration(later, "#111827")).toEqual({});
  });
});
