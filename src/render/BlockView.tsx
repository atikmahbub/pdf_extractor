"use client";

import type { CSSProperties } from "react";
import { blockText, type Block, type Theme } from "@/schema/document";
import { ptToPx, mmToPx } from "@/layout/geometry";
import { fontStack } from "./fonts";

/**
 * Renders one block with its source-derived styling, adjusted by the theme.
 *
 * Both the measurement pass and the visible page use this exact component with
 * the exact same props -- if measurement rendered a different tree from the
 * page, every measured height would be a lie and pagination would drift.
 */

/** Font weights the curated families actually ship; snapping avoids synthetic
 * emboldening, which renders differently between browsers and print. */
const AVAILABLE_WEIGHTS = [400, 500, 600, 700];

export const snapWeight = (w: number): number =>
  AVAILABLE_WEIGHTS.reduce((best, candidate) =>
    Math.abs(candidate - w) < Math.abs(best - w) ? candidate : best,
  );

/** The weight a block actually renders at, after the theme's global shift. */
export const resolvedWeight = (block: Block, theme: Theme): number =>
  snapWeight(
    Math.min(900, Math.max(100, block.style.fontWeight + theme.weightDelta)),
  );

/** The alignment a block actually renders at, after any global override. */
export const resolvedAlign = (block: Block, theme: Theme) =>
  theme.alignOverride ?? block.style.align;

/** Decoration shared by editable, measurement, preview and print rendering. */
export function sectionHeadingDecoration(
  block: Block,
  color: CSSProperties["color"],
): CSSProperties {
  const text = blockText(block).trim();
  const isSectionHeading =
    block.type === "heading" &&
    block.style.fontSizePt <= 18 &&
    text.length > 1 &&
    text.length < 48 &&
    text === text.toUpperCase();

  return isSectionHeading
    ? {
        borderBottom: `1.5px solid ${color ?? "#245f91"}`,
        paddingBottom: ptToPx(3),
      }
    : {};
}

/** The résumé-style identity/subtitle line carries a full-width divider even
 * though it is not an all-caps section heading. */
export function headerDividerDecoration(
  block: Block,
  color: CSSProperties["color"],
): CSSProperties {
  const text = blockText(block).trim();
  const isHeaderSubtitle =
    block.sourcePage === 0 &&
    // Small identity/tagline rows are sometimes classified as paragraphs by
    // the importer even though their full-width vector rule marks them as a
    // résumé header. The visual pattern is more reliable than the semantic
    // block type here.
    block.type !== "list-item" &&
    block.type !== "spacer" &&
    block.style.fontSizePt <= 14 &&
    text.includes("•") &&
    text.length >= 24;

  return isHeaderSubtitle
    ? {
        borderBottom: `1.5px solid ${color ?? "#2e75b6"}`,
        paddingBottom: ptToPx(4),
      }
    : {};
}

export function resolvedStyle(block: Block, theme: Theme): CSSProperties {
  const s = block.style;
  const isHeading = block.type === "heading";

  // Theme values scale the source's own numbers rather than replacing them, so
  // the document keeps its internal size and rhythm relationships.
  const fontSizePt = s.fontSizePt * theme.fontScale;
  const family = theme.fontOverride ?? s.fontFamily;

  const color = isHeading
    ? (theme.headingColorOverride ?? theme.textColorOverride ?? s.color)
    : (theme.textColorOverride ?? s.color);

  const align = resolvedAlign(block, theme);

  return {
    fontFamily: fontStack(family),
    fontSize: `${fontSizePt}pt`,
    fontWeight: resolvedWeight(block, theme),
    fontStyle: s.italic ? "italic" : "normal",
    lineHeight: s.lineHeight * theme.lineHeightScale,
    letterSpacing: `${theme.letterSpacingEm}em`,
    color,
    textAlign: align,
    // User-authored Shift+Enter soft breaks must survive measurement, preview,
    // print and export instead of collapsing back into an ordinary space.
    whiteSpace: "pre-wrap",
    // Never auto-hyphenate. Source PDFs are overwhelmingly set without
    // hyphenation, so turning it on here introduces breaks the original did
    // not have -- a visible fidelity loss on exactly the justified paragraphs
    // it was meant to help.
    hyphens: "manual",
  };
}

/**
 * The gap between two consecutive blocks, in px, after theme scaling.
 *
 * The two blocks' claims are resolved by taking the larger, not the sum. Both
 * are describing the same physical gap, so adding them would double any space
 * a user sets on one side -- and the gap would then change depending on which
 * of the two neighbours they happened to edit. `max` is what CSS margin
 * collapsing and every word processor settle on, for the same reason.
 */
export const gapBetween = (
  previous: Block | undefined,
  block: Block,
  theme: Theme,
): number => {
  if (!previous) return 0;
  const pt = Math.max(previous.style.spaceAfterPt, block.style.spaceBeforePt);
  return ptToPx(pt) * theme.spacingScale;
};

export function BlockView({
  block,
  theme,
  lineRange,
  lineHeightPx,
}: {
  block: Block;
  theme: Theme;
  /** When split across pages, show only these line indices. */
  lineRange?: [number, number];
  lineHeightPx?: number;
}) {
  const inner = <BlockBody block={block} theme={theme} />;

  if (!lineRange || !lineHeightPx) return inner;

  // A split block renders in full inside a clipping window offset by the lines
  // already shown on the previous page. The text is never re-flowed, so its
  // line breaks stay identical to what was measured.
  const [start, end] = lineRange;
  return (
    <div
      style={{
        height: (end - start) * lineHeightPx,
        overflow: "hidden",
        position: "relative",
      }}
    >
      <div style={{ marginTop: -start * lineHeightPx }}>{inner}</div>
    </div>
  );
}

function BlockBody({ block, theme }: { block: Block; theme: Theme }) {
  const base = resolvedStyle(block, theme);
  const indent = mmToPx(block.style.indentMm);

  const blockWeight = resolvedWeight(block, theme);

  const content = block.runs.map((run, i) => {
    const Tag = run.href ? "a" : "span";
    return <Tag
      key={i}
      {...(run.href ? { href: run.href, target: "_blank", rel: "noopener noreferrer" } : {})}
      style={{
        // A bold run is emphasis *relative to its block*: a run inside a 600
        // heading should reach 700, not drop back to it.
        fontWeight: run.bold
          ? snapWeight(Math.min(900, blockWeight + 300))
          : undefined,
        fontStyle: run.italic ? "italic" : undefined,
        fontSize: run.sizeRatio !== 1 ? `${run.sizeRatio}em` : undefined,
        color:
          theme.textColorOverride ??
          (run.color !== block.style.color ? run.color : undefined),
        textDecoration: run.href ? "underline" : undefined,
        textUnderlineOffset: run.href ? "0.14em" : undefined,
      }}
    >
      {run.text}
    </Tag>;
  });

  if (block.type === "list-item") {
    // A real hanging indent: the marker sits in the gutter and wrapped lines
    // align to the text, exactly as the source PDF had it.
    return (
      <div
        style={{
          ...base,
          paddingLeft: indent,
          display: "flex",
          gap: ptToPx(block.style.fontSizePt * theme.fontScale * 0.45),
        }}
      >
        <span style={{ flexShrink: 0 }}>•</span>
        <span style={{ flex: 1, textAlign: base.textAlign }}>{content}</span>
      </div>
    );
  }

  if (block.type === "spacer") {
    return <div style={{ height: ptToPx(block.style.fontSizePt) }} />;
  }

  return (
    <div
      style={{
        ...base,
        paddingLeft: indent,
        ...headerDividerDecoration(block, base.color),
        ...sectionHeadingDecoration(block, base.color),
      }}
    >
      {content}
    </div>
  );
}
