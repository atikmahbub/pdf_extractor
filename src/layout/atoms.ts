import type { Block, PdfDoc, Theme } from "@/schema/document";
import { gapBetween } from "@/render/BlockView";

/**
 * An Atom is the smallest unit the paginator may place on a page.
 *
 * For this document model the mapping is one block to one atom, but the
 * indirection still earns its keep: it is what lets `paginate()` know nothing
 * about PDFs, blocks or themes -- only about heights and break rules.
 */
export interface Atom {
  id: string;
  kind: Block["type"];
  keepWithNext: number;
  breakable: boolean;
  minLinesBefore: number;
  minLinesAfter: number;
  /** Gap contributed above this atom, in px. Never a CSS margin -- see below. */
  gapBefore: number;
  block: Block;
}

/**
 * Gaps are emitted as explicit `gapBefore` numbers and rendered with spacer
 * heights, never with CSS margins. Margin collapsing would make heights
 * non-additive and turn pagination into a simulation of the CSS box model
 * instead of arithmetic. This one decision removes an entire bug class.
 */
export function compileAtoms(doc: PdfDoc, theme: Theme): Atom[] {
  const visible = doc.blocks.filter((b) => !b.hidden);

  return visible.map((block, i) => {
    const next = visible[i + 1];
    const previous = visible[i - 1];

    return {
      id: block.id,
      kind: block.type,
      // A heading must not be stranded at the foot of a page away from the
      // text it introduces.
      keepWithNext: block.type === "heading" && next ? 1 : 0,
      // Paragraphs may split at a line boundary; headings and list items are
      // atomic, since breaking either mid-way reads as a layout bug.
      breakable: block.type === "paragraph",
      minLinesBefore: 2,
      minLinesAfter: 2,
      gapBefore: gapBetween(previous, block, theme),
      block,
    };
  });
}
