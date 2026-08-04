import { describe, expect, it } from "vitest";
import { buildDocument, buildLines } from "./blocks";
import type { RawItem, SourcePage } from "./types";
import { blockText, PdfDoc } from "@/schema/document";

/**
 * Synthetic page geometry. Building RawItems directly lets the layout
 * heuristics be tested against known positions with no PDF binary involved.
 *
 * All coordinates are in PDF points, matching what pdf.js reports at scale 1.
 * A4 is 595.28 x 841.89pt.
 */

const PT_PER_MM = 72 / 25.4;
const PAGE: SourcePage = { index: 0, width: 595.28, height: 841.89 };
const pages = [PAGE];

interface ItemOpts {
  x?: number;
  y?: number;
  size?: number;
  font?: string;
  color?: string;
  page?: number;
  width?: number;
  href?: string;
}

const item = (str: string, o: ItemOpts = {}): RawItem => {
  const size = o.size ?? 11;
  return {
    str,
    x: o.x ?? 60,
    y: o.y ?? 100,
    width: o.width ?? str.length * size * 0.5,
    height: size,
    fontName: o.font ?? "Helvetica",
    fontFamily: o.font ?? "Helvetica",
    fontSize: size,
    skewed: false,
    color: o.color ?? "#111827",
    href: o.href,
    page: o.page ?? 0,
    pageWidth: PAGE.width,
    pageHeight: PAGE.height,
  };
};

describe("buildLines", () => {
  it("merges runs sharing a baseline into one line", () => {
    const lines = buildLines([
      item("Hello", { x: 60, y: 100, width: 30 }),
      item("world", { x: 95, y: 101, width: 30 }),
      item("Next", { x: 60, y: 130 }),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("Hello world");
  });

  it("does not split a kerned word", () => {
    const lines = buildLines([
      item("Engi", { x: 60, y: 100, width: 20 }),
      item("neer", { x: 80.5, y: 100, width: 20 }),
    ]);
    expect(lines[0].text).toBe("Engineer");
  });

  it("scales its baseline tolerance with type size", () => {
    // A 30pt heading's runs vary more in baseline than body text does.
    const lines = buildLines([
      item("Big", { x: 60, y: 100, size: 30 }),
      item("Title", { x: 120, y: 105, size: 30 }),
    ]);
    expect(lines).toHaveLength(1);
  });

  it("keeps lines from different pages apart", () => {
    const lines = buildLines([
      item("A", { y: 100, page: 0 }),
      item("B", { y: 100, page: 1 }),
    ]);
    expect(lines).toHaveLength(2);
  });

  it("takes the dominant size, not the maximum", () => {
    // A superscript must not redefine the line's size.
    const lines = buildLines([
      item("Body text here at eleven point", { x: 60, y: 100, width: 200 }),
      item("2", { x: 262, y: 100, size: 20, width: 5 }),
    ]);
    expect(lines[0].fontSize).toBe(11);
  });

  it("marks a line bold only when most of its ink is bold", () => {
    const mostly = buildLines([
      item("Heading text", { x: 60, y: 100, font: "Arial-Bold", width: 90 }),
      item("x", { x: 152, y: 100, width: 5 }),
    ]);
    const barely = buildLines([
      item("A long regular sentence here", { x: 60, y: 100, width: 160 }),
      item("bold", { x: 222, y: 100, font: "Arial-Bold", width: 20 }),
    ]);
    expect(mostly[0].bold).toBe(true);
    expect(barely[0].bold).toBe(false);
  });
});

/** A two-paragraph document with a heading and a bullet list. */
function sample(): RawItem[] {
  const out: RawItem[] = [];
  out.push(item("Quarterly Report", { x: 60, y: 80, size: 20, font: "Times-Bold" }));
  // Body paragraph: three wrapped lines reaching the right margin.
  out.push(item("The first line of the paragraph runs the full width", { x: 60, y: 120, width: 470 }));
  out.push(item("and the second line also runs the full width here", { x: 60, y: 136, width: 470 }));
  out.push(item("but the third stops early.", { x: 60, y: 152, width: 120 }));
  // A visibly larger gap starts a new block.
  out.push(item("A second paragraph begins after a clear gap", { x: 60, y: 200, width: 470 }));
  out.push(item("• First bullet point", { x: 76, y: 230, width: 200 }));
  out.push(item("• Second bullet point", { x: 76, y: 246, width: 200 }));
  return out;
}

describe("buildDocument", () => {
  const doc = buildDocument(sample(), { pages, filename: "report.pdf" });

  it("returns a schema-valid document", () => {
    expect(() => PdfDoc.parse(doc)).not.toThrow();
  });

  it("titles the document from the filename", () => {
    expect(doc.title).toBe("report");
  });

  it("adopts the source page dimensions", () => {
    expect(doc.pageSize).toBe("SOURCE");
    // Points, not pixels: A4 is 210 x 297mm.
    expect(doc.source.widthMm).toBeCloseTo(210, 1);
    expect(doc.source.heightMm).toBeCloseTo(297, 1);
  });

  it("detects the heading by relative size", () => {
    expect(doc.blocks[0].type).toBe("heading");
    expect(blockText(doc.blocks[0])).toBe("Quarterly Report");
  });

  it("joins wrapped lines into one paragraph block", () => {
    const para = doc.blocks[1];
    expect(para.type).toBe("paragraph");
    expect(blockText(para)).toContain("The first line");
    expect(blockText(para)).toContain("stops early");
  });

  it("starts a new block after a clear vertical gap", () => {
    expect(blockText(doc.blocks[2])).toContain("A second paragraph");
  });

  it("detects bullets as separate list items", () => {
    const bullets = doc.blocks.filter((b) => b.type === "list-item");
    expect(bullets).toHaveLength(2);
    expect(blockText(bullets[0])).toBe("First bullet point");
  });

  it("strips the bullet glyph from stored text", () => {
    for (const b of doc.blocks.filter((x) => x.type === "list-item")) {
      expect(blockText(b)).not.toMatch(/^[•\-*]/);
    }
  });

  it("preserves the heading's larger size in points", () => {
    const heading = doc.blocks[0];
    const para = doc.blocks[1];
    expect(heading.style.fontSizePt).toBeGreaterThan(para.style.fontSizePt);
    // pdf.js already reports points, so a 20pt run stays 20pt.
    expect(heading.style.fontSizePt).toBeCloseTo(20, 1);
  });

  it("preserves weight as a numeric value", () => {
    expect(doc.blocks[0].style.fontWeight).toBe(700);
    expect(doc.blocks[1].style.fontWeight).toBe(400);
  });

  it("detects indented blocks as list items even with no bullet glyph", () => {
    // Chrome and many other generators draw list markers as graphics, so the
    // glyph never reaches the text layer; the shared indent is the only signal.
    const noGlyph = buildDocument(
      [
        item("Body paragraph running the full width of the page", { x: 60, y: 100, width: 470 }),
        item("and a second full-width line of body text here", { x: 60, y: 116, width: 470 }),
        item("and a third full-width line of body text here", { x: 60, y: 132, width: 470 }),
        item("An indented item with no bullet character", { x: 78, y: 170, width: 300 }),
        item("A second indented item, also unmarked", { x: 78, y: 200, width: 300 }),
      ],
      { pages },
    );
    const bullets = noGlyph.blocks.filter((b) => b.type === "list-item");
    expect(bullets).toHaveLength(2);
  });

  it("does not turn a lone indented line into a one-item list", () => {
    // A centred contact line or pull quote is indented too. Lists come in
    // groups, so a single unmatched indent is not one.
    const lone = buildDocument(
      [
        item("Body paragraph running the full width of the page", { x: 60, y: 100, width: 470 }),
        item("and a second full-width line of body text here", { x: 60, y: 116, width: 470 }),
        item("and a third full-width line of body text here", { x: 60, y: 132, width: 470 }),
        item("name@example.com — +880 123 456 — Somewhere", { x: 150, y: 180, width: 250 }),
      ],
      { pages },
    );
    const last = lone.blocks[lone.blocks.length - 1];
    expect(last.type).not.toBe("list-item");
  });

  it("strips a marker drawn from a symbol font", () => {
    // Word draws bullets from Symbol/Wingdings, which pdf.js surfaces as
    // private-use codepoints rather than U+2022.
    const symbolic = buildDocument(
      [
        item("Body paragraph running the full width of the page", { x: 60, y: 100, width: 470 }),
        item("and a second full-width line of body text here", { x: 60, y: 116, width: 470 }),
        item("and a third full-width line of body text here", { x: 60, y: 132, width: 470 }),
        item("\uF0B7 First item drawn with a symbol-font bullet", { x: 78, y: 170, width: 300 }),
        item("\uF0B7 Second item drawn the same way", { x: 78, y: 200, width: 300 }),
      ],
      { pages },
    );
    const bullets = symbolic.blocks.filter((b) => b.type === "list-item");
    expect(bullets).toHaveLength(2);
    for (const b of bullets) {
      expect(blockText(b)).not.toMatch(/[\uF0B7•]/);
    }
  });

  it("never leaves a literal marker in a block that renders its own", () => {
    // Any block classified as a list item renders a bullet, so its text must
    // never still contain one -- that is the "• •" double-bullet bug.
    const mixed = buildDocument(
      [
        item("Body paragraph running the full width of the page", { x: 60, y: 100, width: 470 }),
        item("and a second full-width line of body text here", { x: 60, y: 116, width: 470 }),
        item("and a third full-width line of body text here", { x: 60, y: 132, width: 470 }),
        item("• Item with an explicit glyph", { x: 78, y: 170, width: 300 }),
        item("• Another with an explicit glyph", { x: 78, y: 200, width: 300 }),
      ],
      { pages },
    );
    for (const b of mixed.blocks.filter((x) => x.type === "list-item")) {
      expect(blockText(b).startsWith("•")).toBe(false);
    }
  });

  it("zeroes a list item's own indent, since the marker gutter provides it", () => {
    // Carrying the source indent here as well would double-indent the text.
    const bullet = doc.blocks.find((b) => b.type === "list-item")!;
    expect(bullet.style.indentMm).toBe(0);
  });

  it("derives page margins from where the source's text sits", () => {
    // Text starts at x=60pt, so the left margin should be about 21.2mm.
    expect(doc.theme.marginLeftMm).toBeCloseTo(60 / PT_PER_MM, 0);
  });

  it("measures left and right margins independently", () => {
    // An asymmetric source: text from x=60 to x=500 on a 595pt page, so a
    // 21mm left margin and a 34mm right one. Forcing one value on both sides
    // would narrow the column and push the document onto extra pages.
    const asym = buildDocument(
      [
        item("A line of body text reaching the right margin", { x: 60, y: 100, width: 440 }),
        item("and a second line of the same paragraph here", { x: 60, y: 116, width: 440 }),
        item("and a third line of the same paragraph here", { x: 60, y: 132, width: 440 }),
      ],
      { pages },
    );
    expect(asym.theme.marginLeftMm).toBeCloseTo(60 / PT_PER_MM, 0);
    expect(asym.theme.marginRightMm).toBeCloseTo((595.28 - 500) / PT_PER_MM, 0);
    expect(asym.theme.marginRightMm).toBeGreaterThan(asym.theme.marginLeftMm);
  });

  it("mirrors the left margin when text never reaches the right edge", () => {
    // Ragged-right text: the widest line is a lower bound on the column, not
    // the margin. Trusting the slack beyond it narrows the column and wraps
    // every paragraph earlier, spilling the document onto extra pages.
    const ragged = buildDocument(
      [
        item("Short line one", { x: 60, y: 100, width: 90 }),
        item("A slightly longer second line", { x: 60, y: 116, width: 170 }),
        item("Third line, different length again", { x: 60, y: 132, width: 210 }),
        item("Fourth, also ragged", { x: 60, y: 148, width: 120 }),
      ],
      { pages },
    );
    expect(ragged.theme.marginRightMm).toBeCloseTo(ragged.theme.marginLeftMm, 1);
  });

  it("takes the bottom margin from the page whose text reached furthest", () => {
    // Page 0 fills to y=760; page 1 stops early at y=300. A global maximum
    // would report page 1's slack and inflate the bottom margin on every page,
    // shrinking the content box until the document needs an extra page.
    const twoPage = buildDocument(
      [
        item("Top of page one", { x: 60, y: 100, width: 300, page: 0 }),
        item("Bottom of page one", { x: 60, y: 760, width: 300, page: 0 }),
        item("Short page two", { x: 60, y: 300, width: 300, page: 1 }),
      ],
      { pages: [PAGE, { index: 1, width: 595.28, height: 841.89 }] },
    );
    // 841.89 - (760 + descender) is about 78pt, i.e. roughly 27mm.
    expect(twoPage.theme.marginBottomMm).toBeLessThan(30);
  });

  it("defaults the page target to the source page count", () => {
    const twoPage = buildDocument(
      [...sample(), item("On page two", { page: 1, y: 100 })],
      {
        pages: [PAGE, { index: 1, width: 595.28, height: 841.89 }],
        filename: "x.pdf",
      },
    );
    expect(twoPage.targetPages).toBe(2);
  });

  it("preserves per-block colour", () => {
    const coloured = buildDocument(
      [
        item("Red heading", { y: 80, size: 20, color: "#cc0000" }),
        item("Black body text goes here", { y: 130 }),
      ],
      { pages },
    );
    expect(coloured.blocks[0].style.color).toBe("#cc0000");
    expect(coloured.blocks[1].style.color).toBe("#111827");
  });

  it("detects a centred line", () => {
    const centred = buildDocument(
      [
        item("Left aligned body text that spans the full width", { x: 60, y: 100, width: 470 }),
        item("Centred", { x: 265, y: 140, width: 60 }),
      ],
      { pages },
    );
    const block = centred.blocks.find((b) => blockText(b) === "Centred");
    expect(block?.style.align).toBe("center");
  });

  describe("wrapped list items", () => {
    /**
     * The classic failure: a bullet whose sentence wraps, where the second line
     * becomes its own list item and grows a bullet of its own.
     */
    it("keeps a hanging-indent continuation in the same bullet", () => {
      // Marker at x=60, wrapped text indented to x=76 -- an indent change that
      // naively reads as a new block.
      const doc = buildDocument(
        [
          item("Body paragraph that runs the full width of the page", { x: 60, y: 100, width: 470 }),
          item("• First item whose sentence carries on past the", { x: 60, y: 130, width: 470 }),
          item("end of the line and wraps", { x: 76, y: 146, width: 180 }),
          item("• Second item", { x: 60, y: 168, width: 120 }),
        ],
        { pages },
      );

      const bullets = doc.blocks.filter((b) => b.type === "list-item");
      expect(bullets).toHaveLength(2);
      expect(blockText(bullets[0])).toBe(
        "First item whose sentence carries on past the end of the line and wraps",
      );
      expect(blockText(bullets[1])).toBe("Second item");
    });

    it("keeps a continuation whose first line stopped short of the margin", () => {
      // The first line ends well before the right margin, which the generic
      // rule reads as a finished paragraph.
      const doc = buildDocument(
        [
          item("Body paragraph that runs the full width of the page", { x: 60, y: 100, width: 470 }),
          item("• A short first line", { x: 78, y: 130, width: 150 }),
          item("continuing here", { x: 78, y: 146, width: 120 }),
        ],
        { pages },
      );

      const bullets = doc.blocks.filter((b) => b.type === "list-item");
      expect(bullets).toHaveLength(1);
      expect(blockText(bullets[0])).toBe("A short first line continuing here");
    });

    it("still separates consecutive items set on extra leading", () => {
      // No bullet glyphs at all (Chrome draws markers as graphics), so only the
      // extra space between items distinguishes them from a wrap.
      const doc = buildDocument(
        [
          item("Body paragraph that runs the full width of the page", { x: 60, y: 100, width: 470 }),
          item("and continues onto a second full-width line here", { x: 60, y: 116, width: 470 }),
          item("and a third, so body text defines the margin", { x: 60, y: 132, width: 470 }),
          item("First item running to the right margin of the column", { x: 78, y: 162, width: 452 }),
          item("wrapped continuation", { x: 78, y: 178, width: 150 }),
          item("Second item, a new one", { x: 78, y: 200, width: 200 }),
        ],
        { pages },
      );

      const bullets = doc.blocks.filter((b) => b.type === "list-item");
      expect(bullets).toHaveLength(2);
      expect(blockText(bullets[0])).toBe(
        "First item running to the right margin of the column wrapped continuation",
      );
      expect(blockText(bullets[1])).toBe("Second item, a new one");
    });

    it("does not swallow the paragraph that follows a list", () => {
      const doc = buildDocument(
        [
          item("• A bullet item here", { x: 60, y: 100, width: 200 }),
          item("Back at the margin, a new paragraph entirely", { x: 60, y: 140, width: 470 }),
        ],
        { pages },
      );
      expect(doc.blocks).toHaveLength(2);
      expect(doc.blocks[1].type).toBe("paragraph");
    });

    it("does not mistake a centred line for a bullet", () => {
      // Centring indents a line too, so an indent-only rule turns every centred
      // caption into a stray list item.
      const doc = buildDocument(
        [
          item("Body paragraph running the full width of the column", { x: 60, y: 100, width: 470 }),
          item("and a second full-width line of body text here", { x: 60, y: 116, width: 470 }),
          item("and a third full-width line of body text here", { x: 60, y: 132, width: 470 }),
          item("— End of review —", { x: 250, y: 180, width: 90 }),
        ],
        { pages },
      );
      const last = doc.blocks[doc.blocks.length - 1];
      expect(blockText(last)).toBe("— End of review —");
      expect(last.style.align).toBe("center");
      expect(last.style.indentMm).toBe(0);
      expect(last.type).not.toBe("list-item");
    });

    it("strips only the leading glyph, not one mid-sentence", () => {
      const doc = buildDocument(
        [
          item("• Compare 3 · 4 with 5 · 6 across the range", { x: 60, y: 100, width: 300 }),
        ],
        { pages },
      );
      expect(blockText(doc.blocks[0])).toBe(
        "Compare 3 · 4 with 5 · 6 across the range",
      );
    });
  });

  it("handles an empty document without throwing", () => {
    const empty = buildDocument([], { pages, filename: "empty.pdf" });
    expect(empty.blocks).toEqual([]);
    expect(() => PdfDoc.parse(empty)).not.toThrow();
  });

  it("auto-links a visible domain when the PDF has no annotation", () => {
    const linked = buildDocument([item("Visit pharmaos.bd today")], { pages });
    const linkRun = linked.blocks[0].runs.find((run) => run.href);
    expect(linkRun).toMatchObject({
      text: "pharmaos.bd",
      href: "https://pharmaos.bd",
    });
  });

  it("does not mistake technology names for websites", () => {
    const linked = buildDocument([item("B.Sc using React, Next.js, Node.js and TypeScript")], { pages });
    expect(linked.blocks[0].runs.some((run) => run.href)).toBe(false);
  });

  it("keeps an annotation URL behind ordinary linked words", () => {
    const linked = buildDocument([
      item("Portfolio", { href: "https://example.com/work" }),
    ], { pages });
    expect(linked.blocks[0].runs[0]).toMatchObject({
      text: "Portfolio",
      href: "https://example.com/work",
    });
  });

  it("gives every block a unique id", () => {
    const ids = doc.blocks.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
