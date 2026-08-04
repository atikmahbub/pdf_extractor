import type { Atom } from "./atoms";

/**
 * The pagination engine.
 *
 * This is a pure function: atoms in, page assignment out. It touches no DOM and
 * imports no React, so the break rules can be exhaustively unit-tested with
 * synthetic heights and no browser at all. Everything that renders -- the screen
 * canvas and the Puppeteer print route -- consumes the result of this function
 * rather than deriving its own, which is what makes WYSIWYG structural instead
 * of aspirational.
 */

export interface MeasuredAtom {
  /** Total laid-out height in px at scale 1, excluding gaps. */
  height: number;
  /** Height of a single line box within this atom. */
  lineHeight: number;
  /** Number of line boxes the atom wraps to. */
  lineCount: number;
}

export type HeightMap = Record<string, MeasuredAtom>;

export interface Placement {
  atomId: string;
  /** Gap applied above this atom on its page (0 when first on the page). */
  gapBefore: number;
  height: number;
  /** Set only when a breakable atom was split; [start, end) line indices. */
  lineRange?: [number, number];
  /** True when the atom is taller than a whole page and had to be force-placed. */
  oversized?: boolean;
}

export interface Page {
  index: number;
  placements: Placement[];
  /** Height consumed, including gaps. */
  used: number;
  /** contentHeight - used. */
  free: number;
}

export interface PaginationResult {
  pages: Page[];
  pageCount: number;
  /** Pixels of content sitting beyond `targetPages`. 0 when it fits. */
  overflowPx: number;
  /** overflowPx expressed in body lines, for human-readable warnings. */
  overflowLines: number;
  /** Atoms that could not fit a page even alone. */
  oversizedAtomIds: string[];
}

export interface PaginateOptions {
  contentHeight: number;
  targetPages: number;
  /** Reference line height used to phrase overflow in lines. */
  bodyLineHeight: number;
}

export function paginate(
  atoms: Atom[],
  heights: HeightMap,
  opts: PaginateOptions,
): PaginationResult {
  const { contentHeight } = opts;
  const pages: Page[] = [];
  let current: Placement[] = [];
  let used = 0;
  const oversized: string[] = [];

  const flush = () => {
    pages.push({
      index: pages.length,
      placements: current,
      used,
      free: contentHeight - used,
    });
    current = [];
    used = 0;
  };

  let i = 0;
  /** Line index within atom i when a split left a remainder. */
  let lineOffset = 0;

  while (i < atoms.length) {
    const atom = atoms[i];
    const m = heights[atom.id];

    // A PDF page boundary is authored layout, not spare whitespace. When the
    // source starts a new page (for example SKILLS on page 2), do not pull that
    // content upward merely because the editable rebuild happens to be more
    // compact than the original font metrics.
    if (lineOffset === 0 && atom.block.sourcePage > pages.length) {
      if (current.length > 0) flush();
      while (pages.length < atom.block.sourcePage) flush();
    }

    // An unmeasured atom contributes nothing rather than crashing the layout;
    // the measurement pass will re-run and correct it.
    if (!m) {
      i++;
      lineOffset = 0;
      continue;
    }

    const atPageStart = current.length === 0;
    const gap = atPageStart || lineOffset > 0 ? 0 : atom.gapBefore;

    const remainingLines = m.lineCount - lineOffset;
    const height =
      lineOffset > 0 ? remainingLines * m.lineHeight : m.height;

    const groupHeight =
      lineOffset > 0
        ? height + gap
        : measureKeepGroup(atoms, heights, i, gap);

    if (used + groupHeight <= contentHeight) {
      current.push({
        atomId: atom.id,
        gapBefore: gap,
        height,
        ...(lineOffset > 0
          ? { lineRange: [lineOffset, m.lineCount] as [number, number] }
          : {}),
      });
      used += height + gap;
      i++;
      lineOffset = 0;
      continue;
    }

    // Does not fit. Try splitting a breakable atom at a line boundary.
    if (atom.breakable && m.lineCount > 1) {
      const avail = contentHeight - used - gap;
      const fitLines = Math.floor(avail / m.lineHeight);
      const before = fitLines;
      const after = remainingLines - fitLines;
      if (before >= atom.minLinesBefore && after >= atom.minLinesAfter) {
        current.push({
          atomId: atom.id,
          gapBefore: gap,
          height: before * m.lineHeight,
          lineRange: [lineOffset, lineOffset + before],
        });
        used += before * m.lineHeight + gap;
        lineOffset += before;
        flush();
        continue;
      }
    }

    if (atPageStart) {
      // Taller than an entire empty page. Force-place it so the loop always
      // terminates, and surface it so the UI can tell the user precisely which
      // block is unplaceable rather than silently clipping it.
      oversized.push(atom.id);
      current.push({ atomId: atom.id, gapBefore: 0, height, oversized: true });
      used += height;
      i++;
      lineOffset = 0;
      flush();
      continue;
    }

    flush();
  }

  if (current.length > 0) flush();
  if (pages.length === 0) {
    pages.push({ index: 0, placements: [], used: 0, free: contentHeight });
  }

  const overflowPx = pages
    .slice(opts.targetPages)
    .reduce((sum, p) => sum + p.used, 0);

  return {
    pages,
    pageCount: pages.length,
    overflowPx,
    overflowLines:
      overflowPx > 0 ? Math.ceil(overflowPx / opts.bodyLineHeight) : 0,
    oversizedAtomIds: oversized,
  };
}

/**
 * Height of atom `start` together with everything its keep-with-next chain
 * drags along. The chain is transitive: a section header keeps 2, and the entry
 * header it pulls in keeps 1 of its own, so the whole run must be resolved
 * before deciding whether a break is legal here.
 */
function measureKeepGroup(
  atoms: Atom[],
  heights: HeightMap,
  start: number,
  firstGap: number,
): number {
  let end = start;
  for (let j = start; j <= end && j < atoms.length; j++) {
    end = Math.max(end, Math.min(j + atoms[j].keepWithNext, atoms.length - 1));
  }

  let total = 0;
  for (let k = start; k <= end; k++) {
    const m = heights[atoms[k].id];
    if (!m) continue;
    total += m.height + (k === start ? firstGap : atoms[k].gapBefore);
  }
  return total;
}

/** Convenience lookup: which page did an atom land on? */
export function buildAtomPageIndex(
  result: PaginationResult,
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const page of result.pages) {
    for (const p of page.placements) {
      if (!(p.atomId in map)) map[p.atomId] = page.index;
    }
  }
  return map;
}
