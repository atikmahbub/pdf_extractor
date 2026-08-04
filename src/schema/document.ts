import { z } from "zod";

/**
 * A layout-preserving document model.
 *
 * The goal is to reproduce the *look* of an arbitrary source PDF while staying
 * editable and re-paginatable. That rules out both extremes:
 *
 *  - Absolute x/y positioning reproduces the original exactly but cannot
 *    reflow, so editing a sentence or refitting to 3 pages is impossible.
 *  - A semantic model (headings, lists) reflows beautifully but discards the
 *    visual identity of the source.
 *
 * So each block keeps the visual attributes actually observed in the PDF --
 * size, weight, colour, alignment, indent, spacing -- and those are laid out as
 * a vertical flow. For the overwhelming majority of documents, which are
 * single-column flow to begin with, the reproduction is faithful and the result
 * still reflows.
 */

/** An inline run. Splitting a line into runs preserves bold/italic mid-sentence. */
export const TextRun = z.object({
  text: z.string(),
  bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  /** Relative to the block's font size; captures inline size shifts. */
  sizeRatio: z.number().default(1),
  color: z.string().optional(),
  /** Click target recovered from a PDF link annotation. */
  href: z.string().optional(),
});
export type TextRun = z.infer<typeof TextRun>;

export const BlockType = z.enum([
  "heading",
  "paragraph",
  "list-item",
  "table-row",
  "spacer",
]);
export type BlockType = z.infer<typeof BlockType>;

export const Align = z.enum(["left", "center", "right", "justify"]);

/** Visual attributes measured from the source PDF, in the source's own units. */
export const BlockStyle = z.object({
  fontSizePt: z.number().default(11),
  /** Resolved to a curated web font at render time. */
  fontFamily: z.string().default("serif"),
  /**
   * Numeric rather than a bold flag. PDFs carry semibold, medium and black
   * faces that a boolean would flatten to "bold", losing the distinction the
   * original document drew between, say, a heading and a running subhead.
   */
  fontWeight: z.number().min(100).max(900).default(400),
  italic: z.boolean().default(false),
  color: z.string().default("#111827"),
  align: Align.default("left"),
  /** Left indent in mm, measured from the page's text margin. */
  indentMm: z.number().default(0),
  /** Vertical gap above this block in pt, as observed in the source. */
  spaceBeforePt: z.number().min(0).max(120).default(0),
  /**
   * Vertical gap below this block in pt. Extraction leaves this at zero and
   * records the observed gap as the *next* block's `spaceBeforePt`, since a PDF
   * only reveals the distance between two blocks, not which of them owns it.
   * It exists so a user can push a specific block away from what follows it
   * without having to edit the block below.
   */
  spaceAfterPt: z.number().min(0).max(120).default(0),
  lineHeight: z.number().default(1.35),
  /** Column positions for table-like rows, as fractions of content width. */
  tabStops: z.array(z.number()).default([]),
});
export type BlockStyle = z.infer<typeof BlockStyle>;

export const Block = z.object({
  id: z.string(),
  type: BlockType,
  runs: z.array(TextRun).default([]),
  style: BlockStyle,
  hidden: z.boolean().default(false),
  /** Source page this block came from, for the comparison view. */
  sourcePage: z.number().int().default(0),
});
export type Block = z.infer<typeof Block>;

export const PageSize = z.enum(["A4", "LETTER", "SOURCE"]);
export type PageSize = z.infer<typeof PageSize>;

/**
 * Global adjustments. These *scale* the per-block values rather than replacing
 * them, which is the whole trick behind "customise it without destroying the
 * original design": bumping the font scale keeps the source's own heading /
 * body size relationships intact instead of flattening everything to one size.
 */
export const Theme = z.object({
  fontScale: z.number().min(0.6).max(1.6).default(1),
  lineHeightScale: z.number().min(0.7).max(1.6).default(1),
  spacingScale: z.number().min(0).max(2.5).default(1),
  letterSpacingEm: z.number().min(-0.03).max(0.05).default(0),
  /**
   * Shifts every block's weight by this much, so the source's own weight
   * hierarchy is preserved rather than flattened. Stepped in 100s to land on
   * real font weights.
   */
  weightDelta: z.number().min(-300).max(300).default(0),

  /** null keeps each block's original font; a font id overrides all of them. */
  fontOverride: z.string().nullable().default(null),
  /** null keeps original per-block colours. */
  textColorOverride: z.string().nullable().default(null),
  /** Applied to blocks detected as headings, when set. */
  headingColorOverride: z.string().nullable().default(null),

  /** null keeps each block's own alignment as measured from the source. */
  alignOverride: Align.nullable().default(null),

  marginTopMm: z.number().min(4).max(40).default(18),
  marginBottomMm: z.number().min(4).max(40).default(18),
  /**
   * Left and right are tracked separately because real documents are often
   * asymmetric, and the content *width* is what decides where every line wraps.
   * Forcing one value on both sides narrows the column and silently pushes the
   * document onto more pages than the original had.
   */
  marginLeftMm: z.number().min(4).max(40).default(18),
  marginRightMm: z.number().min(4).max(40).default(18),
});
export type Theme = z.infer<typeof Theme>;

export const SourceInfo = z.object({
  filename: z.string().default(""),
  pageCount: z.number().int().default(0),
  /** Original media box, in mm. */
  widthMm: z.number().default(210),
  heightMm: z.number().default(297),
  /** True when the source contains artwork the editable text reflow cannot reproduce. */
  hasRichGraphics: z.boolean().default(false),
  graphicsCount: z.number().int().min(0).default(0),
});

export const PdfDoc = z.object({
  id: z.string(),
  title: z.string().default("Untitled"),
  pageSize: PageSize.default("SOURCE"),
  targetPages: z.number().int().min(1).max(20).default(2),
  theme: Theme.default(Theme.parse({})),
  blocks: z.array(Block).default([]),
  source: SourceInfo.default(SourceInfo.parse({})),
});
export type PdfDoc = z.infer<typeof PdfDoc>;

/** Plain text of a block, for search, trimming hints and accessibility. */
export const blockText = (b: Block) => b.runs.map((r) => r.text).join("");
