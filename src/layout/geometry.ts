import type { PageSize, PdfDoc, Theme } from "@/schema/document";

/**
 * CSS defines absolute units exactly: 1in = 96px = 25.4mm = 72pt. The page is
 * therefore expressed in real physical units with no DPI conversion layer
 * anywhere -- Chrome's printToPDF honours these same units, so the geometry the
 * screen uses is the geometry the exported PDF uses.
 *
 * All *measurement* happens in px at scale 1. Screen zoom is a CSS transform on
 * an outer wrapper only, so it never contaminates a measured rect.
 */

export const PX_PER_MM = 96 / 25.4;
export const PX_PER_PT = 96 / 72;
/**
 * pdf.js reports every coordinate, size and page dimension in PDF *points* at
 * scale 1 -- not CSS pixels. Extraction must convert with this, never with
 * PX_PER_MM, or the whole document comes out 1.33x too large.
 */
export const PT_PER_MM = 72 / 25.4;

export const mmToPx = (mm: number) => mm * PX_PER_MM;
export const ptToPx = (pt: number) => pt * PX_PER_PT;
export const pxToMm = (px: number) => px / PX_PER_MM;

export const PRESET_DIMENSIONS_MM: Record<
  Exclude<PageSize, "SOURCE">,
  { w: number; h: number }
> = {
  A4: { w: 210, h: 297 },
  LETTER: { w: 215.9, h: 279.4 },
};

export interface PageBox {
  pageWidth: number;
  pageHeight: number;
  contentWidth: number;
  contentHeight: number;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  widthMm: number;
  heightMm: number;
}

/** "SOURCE" keeps the uploaded PDF's own page dimensions. */
export function pageDimensionsMm(doc: PdfDoc): { w: number; h: number } {
  if (doc.pageSize === "SOURCE") {
    return { w: doc.source.widthMm, h: doc.source.heightMm };
  }
  return PRESET_DIMENSIONS_MM[doc.pageSize];
}

export function computePageBox(doc: PdfDoc, theme: Theme): PageBox {
  const dims = pageDimensionsMm(doc);
  const pageWidth = mmToPx(dims.w);
  const pageHeight = mmToPx(dims.h);
  const marginTop = mmToPx(theme.marginTopMm);
  const marginBottom = mmToPx(theme.marginBottomMm);
  const marginLeft = mmToPx(theme.marginLeftMm);
  const marginRight = mmToPx(theme.marginRightMm);

  return {
    pageWidth,
    pageHeight,
    contentWidth: Math.max(1, pageWidth - marginLeft - marginRight),
    contentHeight: Math.max(1, pageHeight - marginTop - marginBottom),
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    widthMm: dims.w,
    heightMm: dims.h,
  };
}

/**
 * Representative body line height, used to express overflow in human terms
 * ("exceeds by 3 lines") rather than as a raw pixel count.
 */
export function bodyLineHeightPx(doc: PdfDoc, theme: Theme): number {
  const paragraphs = doc.blocks.filter((b) => b.type === "paragraph");
  const sample = paragraphs[Math.floor(paragraphs.length / 2)] ?? doc.blocks[0];
  if (!sample) return ptToPx(11) * 1.35;
  return (
    ptToPx(sample.style.fontSizePt * theme.fontScale) *
    sample.style.lineHeight *
    theme.lineHeightScale
  );
}
