import { Block, BlockStyle, PdfDoc, type TextRun } from "@/schema/document";
import { PT_PER_MM } from "@/layout/geometry";
import { resolveFontFamily } from "@/render/fonts";
import type { RawItem, SourceLine, SourcePage } from "./types";

/**
 * Reconstructs a flowing, styled document from positioned PDF text runs.
 *
 * The pipeline is items -> lines -> blocks, and every step preserves visual
 * attributes rather than normalising them away. All of it is pure, so the
 * heuristics can be tested against synthetic geometry with no PDF involved.
 */

let counter = 0;
const nextId = (p: string) => `${p}-${(counter++).toString(36)}`;

/**
 * Unambiguous list markers: nothing else starts a line with one of these.
 *
 * The private-use codepoints matter as much as the standard ones. Word and
 * similar tools draw bullets from Symbol or Wingdings, which have no real
 * Unicode mapping, so pdf.js surfaces them as U+F0B7 and friends. Missing them
 * means the marker is never recognised, never stripped, and ends up printed
 * next to the marker we render ourselves.
 */
const STRONG_BULLET =
  /^[•●○▪▫■□◦◘◙‣⁃∙·➢➤►◾◽\uF0A7\uF0B7\uF076\uF0D8\uF0FC]\s*/;

/**
 * Ambiguous markers. A dash-led line is just as likely to be a centred
 * ornament ("— End of review —") or a dialogue dash, and "1." can open a
 * numbered heading. These only count as list markers on left-aligned text
 * sitting at the body margin.
 */
const WEAK_BULLET = /^([-–—]|\d{1,2}[.)]|[a-z][.)])\s+/i;

/** Either kind, for deciding where one block ends and the next begins. */
const BULLET_GLYPH = new RegExp(
  `(${STRONG_BULLET.source})|(${WEAK_BULLET.source})`,
  "i",
);

/** Merges positioned items into visual lines. */
export function buildLines(items: RawItem[]): SourceLine[] {
  const sorted = [...items].sort(
    (a, b) => a.page - b.page || a.y - b.y || a.x - b.x,
  );

  const lines: SourceLine[] = [];
  for (const item of sorted) {
    if (!item.str.trim()) continue;
    const last = lines[lines.length - 1];
    // Tolerance scales with type size: a 24pt heading's runs vary more in
    // baseline than a 9pt footnote's.
    const tol = Math.max(2, item.fontSize * 0.3);

    if (last && last.page === item.page && Math.abs(last.y - item.y) <= tol) {
      last.items.push(item);
      continue;
    }
    lines.push({
      items: [item],
      text: "",
      page: item.page,
      x: item.x,
      right: item.x + item.width,
      y: item.y,
      fontSize: item.fontSize,
      bold: false,
      italic: false,
      color: item.color,
      fontFamily: item.fontFamily,
    });
  }

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = joinItems(line.items);
    line.x = line.items[0].x;
    line.right = Math.max(...line.items.map((i) => i.x + i.width));
    // The dominant size is the one covering the most horizontal ink, not the
    // maximum: a single superscript must not redefine the line.
    line.fontSize = dominant(line.items, (i) => i.fontSize);
    line.fontFamily = dominant(line.items, (i) => i.fontFamily);
    line.color = dominant(line.items, (i) => i.color);
    line.bold = inkFraction(line.items, isBoldItem) > 0.6;
    line.italic = inkFraction(line.items, isItalicItem) > 0.6;
  }

  return lines;
}

const isBoldItem = (i: RawItem) =>
  /bold|black|heavy|semib|demi/i.test(`${i.fontName} ${i.fontFamily}`);
const isItalicItem = (i: RawItem) =>
  i.skewed || /italic|oblique/i.test(`${i.fontName} ${i.fontFamily}`);

function inkFraction(items: RawItem[], pred: (i: RawItem) => boolean): number {
  const total = items.reduce((w, i) => w + i.width, 0) || 1;
  return items.filter(pred).reduce((w, i) => w + i.width, 0) / total;
}

function dominant<T>(items: RawItem[], pick: (i: RawItem) => T): T {
  const weights = new Map<T, number>();
  for (const i of items) {
    const k = pick(i);
    weights.set(k, (weights.get(k) ?? 0) + Math.max(i.width, 1));
  }
  return [...weights.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * PDF text runs carry no spaces of their own -- a gap is implied by geometry.
 * A space is inserted only where the gap exceeds a fraction of the font size,
 * otherwise kerned runs inside a single word get split ("Engi neer").
 */
function joinItems(items: RawItem[]): string {
  let out = "";
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    if (i > 0) {
      const prev = items[i - 1];
      const gap = cur.x - (prev.x + prev.width);
      if (gap > prev.fontSize * 0.2) out += " ";
    }
    out += cur.str;
  }
  return out.replace(/\s+/g, " ").trim();
}

export interface BuildOptions {
  pages: SourcePage[];
  filename?: string;
  graphicsCount?: number;
}

export function buildDocument(
  items: RawItem[],
  opts: BuildOptions,
): PdfDoc {
  const lines = buildLines(items);
  const page = opts.pages[0] ?? { index: 0, width: 595, height: 842 };

  if (lines.length === 0) {
    return PdfDoc.parse({
      id: nextId("doc"),
      title: opts.filename?.replace(/\.pdf$/i, "") || "Untitled",
      blocks: [],
      source: {
        filename: opts.filename ?? "",
        pageCount: opts.pages.length,
        widthMm: page.width / PT_PER_MM,
        heightMm: page.height / PT_PER_MM,
        hasRichGraphics: (opts.graphicsCount ?? 0) >= 12,
        graphicsCount: opts.graphicsCount ?? 0,
      },
    });
  }

  const bodySize = weightedMedian(lines);
  const textLeft = textMargin(lines);
  const textRight = Math.max(...lines.map((l) => l.right));
  const contentWidth = Math.max(1, textRight - textLeft);

  const blocks = applySectionAccent(groupLinesIntoBlocks(lines, {
    bodySize,
    textLeft,
    contentWidth,
    pageWidth: page.width,
    modalGap: modalLineGap(lines),
    listIndents: recurringIndents(lines, textLeft),
  }));

  const margins = pageMargins(lines, opts.pages, textLeft);

  return PdfDoc.parse({
    id: nextId("doc"),
    title: opts.filename?.replace(/\.pdf$/i, "") || "Untitled",
    pageSize: "SOURCE",
    targetPages: Math.max(1, opts.pages.length),
    blocks,
    // Rounded to the sliders' own step so the controls show clean values.
    theme: {
      marginTopMm: round(clamp(margins.top / PT_PER_MM, 4, 40)),
      marginBottomMm: round(clamp(margins.bottom / PT_PER_MM, 4, 40)),
      marginLeftMm: round(clamp(margins.left / PT_PER_MM, 4, 40)),
      marginRightMm: round(clamp(margins.right / PT_PER_MM, 4, 40)),
    },
    source: {
      filename: opts.filename ?? "",
      pageCount: opts.pages.length,
      widthMm: page.width / PT_PER_MM,
      heightMm: page.height / PT_PER_MM,
      hasRichGraphics: (opts.graphicsCount ?? 0) >= 12,
      graphicsCount: opts.graphicsCount ?? 0,
    },
  });
}

/** Section rules are vector paths and therefore absent from the text layer.
 * Their colour follows the document's display heading in this common résumé
 * pattern, so carry that accent down to compact all-caps section headings. */
function applySectionAccent(blocks: Block[]): Block[] {
  const display = blocks
    .filter((b) => b.type === "heading")
    .sort((a, b) => b.style.fontSizePt - a.style.fontSizePt)[0];
  if (!display) return blocks;
  const accent = display.style.color;

  return blocks.map((block) => {
    const text = block.runs.map((r) => r.text).join("").trim();
    const section =
      block.type === "heading" &&
      block.style.fontSizePt <= 18 &&
      text.length > 1 &&
      text.length < 48 &&
      text === text.toUpperCase();
    return section
      ? {
          ...block,
          style: { ...block.style, color: accent },
          runs: block.runs.map((run) => ({ ...run, color: accent })),
        }
      : block;
  });
}

/**
 * The source's page margins, measured per page and taken at their *tightest*.
 *
 * Measuring globally gets the bottom margin badly wrong. `y` is a baseline, and
 * the last line of a page rarely sits flush against the bottom margin -- page
 * breaks leave slack. A single global maximum therefore reports the slack of
 * whichever page happened to end earliest, inflating the bottom margin by a
 * centimetre or more. That shrinks the content box on *every* page, and a
 * document that filled two pages in the original spills onto a third.
 *
 * Taking the minimum slack across pages helps, but does not solve it: with only
 * a page or two to sample, every page can end short of the margin. The bottom
 * margin is fundamentally *not* observable from a paginated PDF, whereas the
 * top margin is -- content always begins exactly at it. So the bottom is
 * additionally bounded by the top, on the near-universal convention that a
 * document's bottom margin is no larger than its top. That bound is what stops
 * an over-measured bottom margin from shrinking every page.
 */
function pageMargins(
  lines: SourceLine[],
  pages: SourcePage[],
  textLeft: number,
): { top: number; bottom: number; left: number; right: number } {
  const byPage = new Map<number, SourceLine[]>();
  for (const l of lines) {
    const list = byPage.get(l.page);
    if (list) list.push(l);
    else byPage.set(l.page, [l]);
  }

  let top = Infinity;
  let bottom = Infinity;
  let right = Infinity;

  for (const [index, pageLines] of byPage) {
    const page = pages[index] ?? pages[0];
    if (!page) continue;

    // `y` is a baseline: the glyphs extend up by roughly the ascent and down by
    // the descent, so the ink box is wider than the baseline alone suggests.
    const inkTop = Math.min(...pageLines.map((l) => l.y - l.fontSize * 0.78));
    const inkBottom = Math.max(...pageLines.map((l) => l.y + l.fontSize * 0.22));
    const inkRight = Math.max(...pageLines.map((l) => l.right));

    top = Math.min(top, inkTop);
    bottom = Math.min(bottom, page.height - inkBottom);
    right = Math.min(right, page.width - inkRight);
  }

  // The right margin is only observable when lines actually reach it. In
  // ragged-right text they do not, so the widest line is a lower bound on the
  // column and the slack beyond it is not margin at all. Trusting it narrows
  // the text column, which makes every paragraph wrap earlier and pushes the
  // document onto extra pages -- the same failure as an over-measured bottom
  // margin, in the other axis.
  const reachesRight = rightEdgeRecurs(lines);

  const topMargin = Number.isFinite(top) ? Math.max(0, top) : 0;
  const bottomSlack = Number.isFinite(bottom) ? Math.max(0, bottom) : topMargin;
  const leftMargin = Math.max(0, textLeft);
  const rightSlack = Number.isFinite(right) ? Math.max(0, right) : leftMargin;

  return {
    top: topMargin,
    bottom: Math.min(bottomSlack, topMargin),
    left: leftMargin,
    // Where lines demonstrably reach the right edge, that edge is the margin;
    // otherwise fall back to mirroring the left, which is what the
    // overwhelming majority of documents actually use.
    right: reachesRight ? rightSlack : Math.min(rightSlack, leftMargin),
  };
}

/**
 * Whether several lines end at the same right edge, which is what
 * distinguishes a justified or full-measure column from ragged-right text that
 * merely happens to have one long line.
 */
function rightEdgeRecurs(lines: SourceLine[]): boolean {
  if (lines.length < 3) return false;

  const counts = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.right / 2) * 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const widest = Math.max(...counts.keys());
  const atWidest = counts.get(widest) ?? 0;
  return atWidest >= Math.max(2, lines.length * 0.15);
}

interface GroupCtx {
  bodySize: number;
  textLeft: number;
  contentWidth: number;
  pageWidth: number;
  /** Most common gap between consecutive lines: the document's own leading. */
  modalGap: number;
  /**
   * Left edges, bucketed to 2pt, that several lines share. Lists come in
   * groups, so a recurring indent is a list; a one-off indent is not.
   */
  listIndents: Set<number>;
}

function recurringIndents(lines: SourceLine[], textLeft: number): Set<number> {
  const counts = new Map<number, number>();
  for (const l of lines) {
    if (l.x - textLeft <= 6) continue;
    const k = Math.round(l.x / 2) * 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return new Set(
    [...counts.entries()].filter(([, n]) => n >= 2).map(([x]) => x),
  );
}

/**
 * The document's natural leading, measured rather than assumed.
 *
 * A fixed multiple of font size does not work: real leading lands anywhere
 * between 1.1x and 1.6x, and a threshold that sits *on* the actual value splits
 * every wrapped line into its own block. Taking the mode of observed gaps
 * calibrates the paragraph-break test to the document in hand.
 */
function modalLineGap(lines: SourceLine[]): number {
  const counts = new Map<number, number>();
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].page !== lines[i - 1].page) continue;
    const gap = lines[i].y - lines[i - 1].y;
    if (gap <= 0 || gap > 60) continue;
    const k = Math.round(gap * 2) / 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best?.[0] ?? 14;
}

function groupLinesIntoBlocks(
  lines: SourceLine[],
  ctx: GroupCtx,
): Block[] {
  const blocks: Block[] = [];
  let current: SourceLine[] = [];
  /** Baseline of the last line already emitted, for measuring the next gap. */
  let prevEndY: number | null = null;

  const flush = () => {
    if (current.length === 0) return;
    blocks.push(makeBlock(current, ctx, prevEndY));
    prevEndY = current[current.length - 1].y;
    current = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = lines[i - 1];

    if (!prev || prev.page !== line.page) {
      flush();
      current = [line];
      continue;
    }

    const gap = line.y - prev.y;
    // Calibrated against the document's own leading, with a floor so a
    // document of uniformly large type is not over-split.
    const expected = Math.max(ctx.modalGap * 1.25, line.fontSize * 1.15);

    // The line the current block started on, which is what a wrapped line must
    // be judged against -- not merely the line immediately before it.
    const blockFirst = current[0] ?? line;

    /**
     * A wrapped continuation of the list item already in progress.
     *
     * List items are the one case where the generic block-splitting rules
     * actively misfire, in two ways:
     *
     *  - A hanging indent puts continuation lines *further* right than the
     *    marker line, which reads as an indent change and starts a new block.
     *  - A first line that happens to stop short of the right margin reads as
     *    a finished paragraph, so the wrap starts a new block.
     *
     * Either way the continuation becomes its own list item and gets its own
     * bullet -- the classic "second half of my sentence grew a bullet" bug. A
     * genuine next item is still distinguishable: it carries a bullet glyph, or
     * it sits on extra leading, or it returns to the marker's own indent.
     */
    const inList =
      BULLET_GLYPH.test(blockFirst.text) ||
      blockFirst.x - ctx.textLeft > 6;

    const isWrappedListLine =
      current.length > 0 &&
      inList &&
      !BULLET_GLYPH.test(line.text) &&
      Math.abs(line.fontSize - blockFirst.fontSize) <= 0.6 &&
      line.bold === blockFirst.bold &&
      // Bounded in absolute terms as well as relative: real leading rarely
      // exceeds ~1.9x the type size, so anything looser is deliberate space
      // above a new item rather than a wrap -- and unlike the modal gap, this
      // holds even in a short document where the mode is unreliable.
      gap <= Math.min(expected, blockFirst.fontSize * 1.9) &&
      // Deeper than the marker line (hanging indent), or on leading tight
      // enough that it cannot be a new item with its own spacing above it.
      (line.x - blockFirst.x > 2 || gap <= ctx.modalGap * 1.08);

    const startsNewBlock =
      !isWrappedListLine &&
      // A vertical gap noticeably larger than this document's normal leading.
      (gap > expected ||
        // An explicit bullet glyph always begins its own block.
        BULLET_GLYPH.test(line.text) ||
        // A change in size or weight marks a different kind of text.
        Math.abs(line.fontSize - prev.fontSize) > 0.6 ||
        line.bold !== prev.bold ||
        // A previous line that stopped well short of the right margin ended its
        // paragraph -- it was not wrapped. This is what separates consecutive
        // list items whose vertical gap is only slightly above normal leading.
        prev.right < ctx.textLeft + ctx.contentWidth * 0.75 ||
        // An indent change starts a new block: entering or leaving a list.
        Math.abs(line.x - blockFirst.x) > 4);

    if (startsNewBlock) {
      flush();
      current = [line];
    } else {
      current.push(line);
    }
  }
  flush();

  return blocks;
}

function makeBlock(
  lines: SourceLine[],
  ctx: GroupCtx,
  prevEndY: number | null,
): Block {
  const first = lines[0];
  const text = lines.map((l) => l.text).join(" ");
  const align = detectAlign(lines, ctx);

  // A weak marker only counts on left-aligned text; otherwise a centred line
  // beginning with an em dash is read as a bullet and has its dash eaten.
  const hasGlyph =
    STRONG_BULLET.test(text) || (WEAK_BULLET.test(text) && align === "left");

  // Many generators (Chrome among them) draw list markers as graphics rather
  // than text, so the glyph never reaches the text layer. A block indented
  // past the body margin is the reliable structural signal in those files --
  // but only for left-aligned text, and only when the indent is *corroborated*
  // by other blocks sharing it. A lone indented block is a centred contact
  // line or a pull quote, not a one-item list.
  const indented =
    align === "left" &&
    first.x - ctx.textLeft > 6 &&
    ctx.listIndents.has(Math.round(first.x / 2) * 2);

  const isBullet = hasGlyph || indented;

  const type = isBullet
    ? "list-item"
    : // A heading is short, and either larger or bolder than body text.
      text.length < 90 &&
        (first.fontSize > ctx.bodySize * 1.12 ||
          (first.bold && first.fontSize >= ctx.bodySize))
      ? "heading"
      : "paragraph";

  // Vertical space above, taken from the actual gap in the source so the
  // document's own rhythm survives.
  const spaceBeforePt =
    prevEndY === null
      ? 0
      : clamp(first.y - first.fontSize - prevEndY, 0, 40);

  // Strip whenever a marker will be rendered. Stripping only when the glyph
  // was the *reason* for the classification leaves a literal bullet in the
  // text of any block detected by indent instead -- printed right beside ours.
  const runs = buildRuns(lines, isBullet);

  const style = BlockStyle.parse({
    // Already in points -- pdf.js works in PDF units, so no conversion.
    fontSizePt: first.fontSize,
    fontFamily: resolveFontFamily(first.fontFamily, first.items[0].fontName),
    fontWeight: first.bold ? 700 : 400,
    italic: first.italic,
    color: first.color,
    align,
    // A list item's own indent is consumed by the rendered marker gutter, so
    // carrying it here as well would double-indent the text.
    // Centred/right text already gets its horizontal position from alignment.
    // Carrying its observed x-coordinate as padding applies the position twice
    // (the 64mm indent seen on centred Portfolio/GitHub/LinkedIn blocks).
    indentMm:
      isBullet || align !== "left"
        ? 0
        : Math.max(0, (first.x - ctx.textLeft) / PT_PER_MM),
    spaceBeforePt,
    lineHeight: estimateLineHeight(lines),
  });

  return Block.parse({
    id: nextId("b"),
    type,
    runs,
    style,
    hidden: false,
    sourcePage: first.page,
  });
}

/**
 * Splits lines into runs so bold or italic emphasis inside a sentence survives
 * the round trip instead of being flattened to the line's dominant style.
 */
function buildRuns(lines: SourceLine[], stripBullet: boolean): TextRun[] {
  const runs: TextRun[] = [];
  const baseSize = lines[0].fontSize;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (li > 0) appendText(runs, " ");

    for (let ii = 0; ii < line.items.length; ii++) {
      const item = line.items[ii];
      let text = item.str;

      if (ii > 0) {
        const prev = line.items[ii - 1];
        const gap = item.x - (prev.x + prev.width);
        if (gap > prev.fontSize * 0.2) text = ` ${text}`;
      }

      const run: TextRun = {
        text,
        bold: isBoldItem(item),
        italic: isItalicItem(item),
        sizeRatio: baseSize > 0 ? item.fontSize / baseSize : 1,
        color: item.color,
        href: item.href,
      };

      const last = runs[runs.length - 1];
      if (
        last &&
        last.bold === run.bold &&
        last.italic === run.italic &&
        last.color === run.color &&
        last.href === run.href &&
        Math.abs(last.sizeRatio - run.sizeRatio) < 0.02
      ) {
        last.text += run.text;
      } else {
        runs.push(run);
      }
    }
  }

  if (stripBullet && runs.length > 0) {
    runs[0] = { ...runs[0], text: runs[0].text.replace(BULLET_GLYPH, "") };
  }

  return detectVisibleLinks(runs
    .map((r) => ({ ...r, text: r.text.replace(/\s+/g, " ") }))
    .filter((r) => r.text.length > 0));
}

/**
 * Browsers and hosted PDF editors auto-link visible domains even when the PDF
 * has no Link annotation at all. Keep annotation URLs as the authority, then
 * apply that same useful fallback to otherwise-unlinked text runs.
 */
function detectVisibleLinks(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  const visibleLink = /(?:https?:\/\/|www\.)[^\s,;]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}/gi;

  for (const run of runs) {
    if (run.href) {
      out.push(run);
      continue;
    }

    let cursor = 0;
    for (const match of run.text.matchAll(visibleLink)) {
      const start = match.index;
      const raw = match[0];
      // Sentence punctuation is not part of a URL even when adjacent in a PDF
      // text item. Parentheses are deliberately trimmed only from the end.
      const value = raw.replace(/[.)!?]+$/g, "");
      const tld = value.split(".").pop()?.toLowerCase();
      // Programming/library names are common in CVs and happen to resemble
      // domains, but `.js`, `.ts`, `.py`, etc. are not navigation targets.
      if (tld && ["js", "ts", "jsx", "tsx", "py", "rb", "cs", "cpp"].includes(tld)) {
        continue;
      }
      if (/^[A-Z]\.[A-Z][a-z]?$/.test(value)) continue;
      if (start > cursor) out.push({ ...run, text: run.text.slice(cursor, start) });
      const href = value.includes("@")
        ? `mailto:${value}`
        : /^https?:\/\//i.test(value)
          ? value
          : `https://${value.replace(/^www\./i, "")}`;
      out.push({ ...run, text: value, href });
      cursor = start + value.length;
    }
    if (cursor < run.text.length) out.push({ ...run, text: run.text.slice(cursor) });
  }

  return out;
}

function appendText(runs: TextRun[], text: string) {
  const last = runs[runs.length - 1];
  if (last) last.text += text;
}

function detectAlign(
  lines: SourceLine[],
  ctx: GroupCtx,
): "left" | "center" | "right" | "justify" {
  const left = lines[0].x;
  const right = lines[0].right;
  const contentRight = ctx.textLeft + ctx.contentWidth;

  const leftGap = left - ctx.textLeft;
  const rightGap = contentRight - right;

  // Centred when the slack is meaningful and roughly equal on both sides.
  if (
    leftGap > ctx.contentWidth * 0.08 &&
    Math.abs(leftGap - rightGap) < ctx.contentWidth * 0.06
  ) {
    return "center";
  }
  if (rightGap < ctx.contentWidth * 0.02 && leftGap > ctx.contentWidth * 0.15) {
    return "right";
  }
  // Multi-line blocks whose inner lines all reach the right margin are
  // justified in the source.
  if (lines.length > 2) {
    const inner = lines.slice(0, -1);
    const flush = inner.filter(
      (l) => contentRight - l.right < ctx.contentWidth * 0.02,
    );
    if (flush.length === inner.length) return "justify";
  }
  return "left";
}

function estimateLineHeight(lines: SourceLine[]): number {
  if (lines.length < 2) return 1.35;
  const deltas: number[] = [];
  for (let i = 1; i < lines.length; i++) deltas.push(lines[i].y - lines[i - 1].y);
  const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  return clamp(avg / (lines[0].fontSize || 1), 1, 2.2);
}

/** Median font size weighted by how much text is set at each size. */
function weightedMedian(lines: SourceLine[]): number {
  const weighted: Array<{ size: number; weight: number }> = lines.map((l) => ({
    size: l.fontSize,
    weight: l.text.length,
  }));
  weighted.sort((a, b) => a.size - b.size);
  const total = weighted.reduce((s, w) => s + w.weight, 0);
  let acc = 0;
  for (const w of weighted) {
    acc += w.weight;
    if (acc >= total / 2) return w.size;
  }
  return weighted[0]?.size ?? 11;
}

/**
 * The page's text margin: the *smallest* left edge that recurs often enough to
 * be structural.
 *
 * Taking the single most common edge fails on list-heavy documents, where
 * indented items can outnumber body lines and the margin ends up defined by the
 * list -- after which nothing reads as indented and no list is detected at all.
 * Taking the outright minimum fails the other way, on a single stray outdented
 * line. Smallest-frequent gets both right.
 */
function textMargin(lines: SourceLine[]): number {
  const counts = new Map<number, number>();
  for (const l of lines) {
    // Bucket to 2pt so near-identical margins count as the same edge.
    const k = Math.round(l.x / 2) * 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (counts.size === 0) return 0;

  const threshold = Math.max(2, lines.length * 0.15);
  const frequent = [...counts.entries()]
    .filter(([, n]) => n >= threshold)
    .map(([x]) => x);

  if (frequent.length > 0) return Math.min(...frequent);
  // Nothing recurs (a very short document): fall back to the commonest edge.
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** To the nearest 0.5mm, matching the margin sliders' step. */
const round = (v: number) => Math.round(v * 2) / 2;
