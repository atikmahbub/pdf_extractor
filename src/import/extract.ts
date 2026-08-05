import type { RawItem, SourcePage } from "./types";

/**
 * Pulls text runs out of a PDF with the visual attributes needed to reproduce
 * its look: position, size, font, weight, slant and colour. A plain text dump
 * throws all of that away, which is why most "PDF to editable" tools produce
 * something that reads right and looks nothing like the original.
 */
export async function extractPdf(data: Uint8Array): Promise<{
  items: RawItem[];
  pages: SourcePage[];
  graphicsCount: number;
}> {
  // pdf.js 6 constructs an identity DOMMatrix while its module is loading,
  // even for server-side text extraction where no canvas is ever used. Node
  // 20 does not provide that browser global, so give it the small matrix shape
  // needed by the extraction path before importing the package.
  ensureServerDomMatrix();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const doc = await pdfjs.getDocument({
    data,
    // Only text geometry is needed, never glyph rendering. Keeps untrusted
    // uploads away from font construction entirely.
    useSystemFonts: false,
    disableFontFace: true,
  }).promise;

  const items: RawItem[] = [];
  const pages: SourcePage[] = [];
  let graphicsCount = 0;

  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const links = await extractLinks(page, viewport.transform);

    pages.push({
      index: pageNo - 1,
      width: viewport.width,
      height: viewport.height,
    });

    // Colour lives in the graphics state, not on the text item, so the
    // operator list is walked to recover the fill in force for each glyph.
    // This also populates commonObjs, which is where the real font names live.
    const graphics = await inspectOperators(page);
    const glyphColors = graphics.glyphColors;
    graphicsCount += graphics.graphicsCount;
    const fontNames = resolveFontNames(page, content.styles);
    let glyphCursor = 0;

    for (const item of content.items) {
      // Marked-content entries carry no glyphs and must not advance the
      // cursor, or every later run would read the wrong colour.
      if (!("str" in item)) continue;
      if (!item.str) {
        glyphCursor += item.str.length;
        continue;
      }

      // transform = [a, b, c, d, e, f]; e/f translate, d is the vertical scale
      // which equals the rendered font size.
      const [a, b, c, d, e, f] = item.transform;
      const fontSize = Math.abs(d) || item.height || 10;
      const styles = content.styles as
        | Record<string, { fontFamily?: string; ascent?: number }>
        | undefined;
      const key = (item as { fontName?: string }).fontName ?? "";
      const style = styles?.[key];

      items.push({
        str: item.str,
        x: e,
        // PDF's origin is bottom-left; flip so y grows downward and ordinary
        // top-to-bottom sorting works.
        y: viewport.height - f,
        width: item.width,
        height: item.height,
        // The resolved name ("AAAAAA+Georgia-Bold"), not the opaque key.
        fontName: fontNames.get(key) ?? key,
        fontFamily: style?.fontFamily ?? "",
        fontSize,
        // Some PDF generators use a regular font and shear its text matrix to
        // draw italics, so the font name contains no "Italic" hint. Detect
        // that normalized shear as well as the older scale-ratio signal.
        skewed:
          Math.abs(c / (d || 1)) > 0.06 ||
          Math.abs(b / (a || 1)) > 0.06 ||
          Math.abs(a / (d || 1) - 1) > 0.02,
        color: colorForRange(
          glyphColors,
          glyphCursor,
          visibleCharacterCount(item.str),
        ),
        href: linkAt(links, e, viewport.height - f, item.width, fontSize),
        page: pageNo - 1,
        pageWidth: viewport.width,
        pageHeight: viewport.height,
      });

      glyphCursor += visibleCharacterCount(item.str);
    }
  }

  return { items, pages, graphicsCount };
}

interface LinkRect { left: number; top: number; right: number; bottom: number; href: string }

async function extractLinks(
  page: { getAnnotations: (opts?: { intent?: string }) => Promise<unknown[]> },
  transform: number[],
): Promise<LinkRect[]> {
  try {
    const annotations = await page.getAnnotations({ intent: "display" });
    const out: LinkRect[] = [];
    for (const raw of annotations) {
      const a = raw as { subtype?: string; url?: string; unsafeUrl?: string; rect?: number[] };
      const href = a.url ?? a.unsafeUrl;
      if (a.subtype !== "Link" || !href || !a.rect) continue;
      const [a0, b0, c0, d0, e0, f0] = transform;
      const [rx1, ry1, rx2, ry2] = a.rect;
      const x1 = a0 * rx1 + c0 * ry1 + e0;
      const y1 = b0 * rx1 + d0 * ry1 + f0;
      const x2 = a0 * rx2 + c0 * ry2 + e0;
      const y2 = b0 * rx2 + d0 * ry2 + f0;
      out.push({ left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2), href });
    }
    return out;
  } catch {
    return [];
  }
}

function linkAt(links: LinkRect[], x: number, baselineY: number, width: number, fontSize: number): string | undefined {
  const left = x;
  const right = x + width;
  const top = baselineY - fontSize;
  const bottom = baselineY + fontSize * 0.25;
  return links.find((l) => right > l.left && left < l.right && bottom > l.top && top < l.bottom)?.href;
}

function ensureServerDomMatrix() {
  if (typeof globalThis.DOMMatrix !== "undefined") return;

  class ServerDomMatrix {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
    constructor(init?: number[]) {
      if (init && init.length >= 6) [this.a, this.b, this.c, this.d, this.e, this.f] = init;
    }
  }

  Object.defineProperty(globalThis, "DOMMatrix", {
    value: ServerDomMatrix,
    configurable: true,
    writable: true,
  });
}

/**
 * The fill colour in force at each drawn glyph, in draw order.
 *
 * Colour cannot be matched to text by position: `showText` fires once per glyph
 * (thousands of ops) while `getTextContent` returns a few dozen merged runs, and
 * the operator coordinates are in text space rather than the flipped viewport
 * space the runs report. Draw order, however, is shared by both -- text items
 * come back in exactly the order their glyphs were painted -- so a cumulative
 * glyph count maps runs onto this array reliably.
 */
/**
 * Recovers the real font name behind each opaque text-content key.
 *
 * `getTextContent` reports fonts as generated keys like `g_d0_f1` with
 * `fontFamily: "serif"` and no weight or slant information whatsoever -- so a
 * document set in Georgia-Bold looks identical to one set in Georgia. The
 * actual name ("AAAAAA+Georgia-Bold") is only available from the font objects
 * in `commonObjs`, which `getOperatorList` populates. Without this, bold
 * headings in any Chrome-generated PDF silently import as regular weight.
 */
function resolveFontNames(
  page: { commonObjs?: { get: (key: string) => unknown } },
  styles: unknown,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!page.commonObjs || !styles || typeof styles !== "object") return out;

  for (const key of Object.keys(styles as Record<string, unknown>)) {
    try {
      const font = page.commonObjs.get(key) as { name?: string } | undefined;
      if (font?.name) out.set(key, font.name);
    } catch {
      // Not every key resolves to a loaded font; the opaque key is then used
      // as-is and the block falls back to regular weight.
    }
  }
  return out;
}

async function inspectOperators(page: {
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
}): Promise<{ glyphColors: string[]; graphicsCount: number }> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const OPS = pdfjs.OPS;
    const ops = await page.getOperatorList();
    const colors: string[] = [];
    let graphicsCount = 0;

    let current = DEFAULT_INK;

    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];

      if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject ||
        fn === OPS.paintFormXObjectBegin ||
        fn === OPS.constructPath ||
        fn === OPS.shadingFill
      ) {
        graphicsCount++;
      }

      if (fn === OPS.setFillRGBColor) {
        const parsed = toHex(args);
        if (parsed) current = parsed;
      } else if (fn === OPS.setFillGray) {
        const v = args[0];
        if (typeof v === "number" && Number.isFinite(v)) {
          current = rgbToHex(v, v, v);
        }
      } else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        // `showSpacedText` interleaves numeric kerning adjustments with glyph
        // objects. Counting those numbers as characters shifts every later
        // colour onto the wrong words (most visibly, a blue link colour lands
        // on the first line of the following black paragraph).
        const sequence = Array.isArray(args[0]) ? args[0] : [];
        const glyphs = sequence.filter((entry) => typeof entry !== "number");

        // One PDF glyph is not necessarily one text-content character. Fonts
        // commonly encode ligatures such as "fi" as a single glyph whose
        // unicode value expands to two characters. Counting that glyph once
        // makes the colour cursor drift, so a blue URL can colour a later
        // black heading. Mirror the unicode expansion used by pdf.js instead.
        if (glyphs.length === 0) {
          colors.push(current);
        } else {
          for (const glyph of glyphs) {
            const unicode =
              glyph && typeof glyph === "object" && "unicode" in glyph
                ? (glyph as { unicode?: unknown }).unicode
                : undefined;
            if (typeof unicode === "string") {
              // Text content synthesises spaces from positioning and PDF
              // operators may also contain explicit space glyphs. Neither
              // carries useful ink, and counting only one side makes every
              // subsequent colour drift. Align on visible characters only.
              for (const character of unicode) {
                if (!/\s/u.test(character)) colors.push(current);
              }
            } else {
              colors.push(current);
            }
          }
        }
      }
    }
    return { glyphColors: colors, graphicsCount };
  } catch {
    // Colour is an enhancement, never a prerequisite: if the operator list
    // cannot be read, blocks fall back to the default ink colour.
    return { glyphColors: [], graphicsCount: 0 };
  }
}

const DEFAULT_INK = "#111827";

/** Colour alignment ignores whitespace because pdf.js can synthesize it from
 * glyph positioning even when the PDF has no corresponding painted glyph. */
function visibleCharacterCount(text: string): number {
  return Array.from(text).filter((character) => !/\s/u.test(character)).length;
}

/** The dominant colour across a run's glyphs, so one stray glyph cannot win. */
function colorForRange(
  colors: string[],
  start: number,
  length: number,
): string {
  if (colors.length === 0 || length <= 0) return DEFAULT_INK;

  const counts = new Map<string, number>();
  const end = Math.min(start + length, colors.length);
  for (let i = start; i < end; i++) {
    const c = colors[i];
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  if (counts.size === 0) return DEFAULT_INK;
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/** Accepts [r,g,b], a packed array-like, or a CSS string; rejects anything else. */
function toHex(args: unknown[]): string | null {
  const flat =
    args.length >= 3
      ? args.slice(0, 3)
      : Array.isArray(args[0]) || ArrayBuffer.isView(args[0])
        ? Array.from(args[0] as ArrayLike<number>).slice(0, 3)
        : null;

  if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) {
    return args[0].toLowerCase();
  }
  if (!flat || flat.length < 3) return null;

  const nums = flat.map(Number);
  if (!nums.every((n) => Number.isFinite(n))) return null;
  return rgbToHex(nums[0], nums[1], nums[2]);
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => {
    const n = v <= 1 ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  };
  return `#${to(r)}${to(g)}${to(b)}`;
}
