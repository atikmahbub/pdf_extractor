import type { TextRun } from "@/schema/document";

/**
 * Inline formatting operates on runs.
 *
 * A block's text is a sequence of runs, each carrying its own weight, slant,
 * size and colour. Formatting a selection therefore means splitting runs at the
 * selection boundaries and patching only the pieces inside it — which is what
 * makes it possible to bold one word of a line without touching the rest.
 *
 * Everything here is pure and offset-based, so it can be tested exhaustively
 * without a DOM or a selection.
 */

export type RunPatch = Partial<Omit<TextRun, "text">>;

export const runsText = (runs: TextRun[]): string =>
  runs.map((r) => r.text).join("");

const EMPTY: TextRun = { text: "", bold: false, italic: false, sizeRatio: 1 };

/** Adjacent runs with identical styling are merged so runs cannot fragment
 * indefinitely as the user formats and unformats overlapping ranges. */
export function normaliseRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (
      last &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      last.color === run.color &&
      last.href === run.href &&
      Math.abs(last.sizeRatio - run.sizeRatio) < 1e-6
    ) {
      last.text += run.text;
    } else {
      out.push({ ...run });
    }
  }
  return out.length > 0 ? out : [{ ...EMPTY }];
}

/**
 * Splits the run list at a character offset, returning the index of the run
 * that now begins exactly at that offset.
 */
function splitAt(runs: TextRun[], offset: number): TextRun[] {
  if (offset <= 0) return runs;

  const out: TextRun[] = [];
  let seen = 0;

  for (const run of runs) {
    const start = seen;
    const end = seen + run.text.length;

    if (offset > start && offset < end) {
      const cut = offset - start;
      out.push({ ...run, text: run.text.slice(0, cut) });
      out.push({ ...run, text: run.text.slice(cut) });
    } else {
      out.push({ ...run });
    }
    seen = end;
  }
  return out;
}

/**
 * Applies a style patch to the characters in [start, end).
 *
 * Offsets are in characters over the block's plain text, which is exactly what
 * a DOM selection can be reduced to — so the caller never has to reason about
 * which runs a selection happens to straddle.
 */
export function applyRunStyle(
  runs: TextRun[],
  start: number,
  end: number,
  patch: RunPatch,
): TextRun[] {
  const total = runsText(runs).length;
  const from = Math.max(0, Math.min(start, total));
  const to = Math.max(from, Math.min(end, total));
  if (from === to) return runs;

  const split = splitAt(splitAt(runs, from), to);

  let seen = 0;
  const patched = split.map((run) => {
    const runStart = seen;
    seen += run.text.length;
    const inside = runStart >= from && runStart < to;
    return inside ? { ...run, ...patch } : run;
  });

  return normaliseRuns(patched);
}

/** Whether every character in [start, end) already satisfies a predicate. */
export function rangeHasStyle(
  runs: TextRun[],
  start: number,
  end: number,
  predicate: (run: TextRun) => boolean,
): boolean {
  if (end <= start) return false;

  let seen = 0;
  let sawAny = false;

  for (const run of runs) {
    const runStart = seen;
    const runEnd = seen + run.text.length;
    seen = runEnd;
    if (runEnd <= start || runStart >= end) continue;
    sawAny = true;
    if (!predicate(run)) return false;
  }
  return sawAny;
}

/**
 * Rewrites a block's text while keeping as much inline formatting as possible.
 *
 * A plain-text edit gives us only the new string, so the styling of the changed
 * region is genuinely unknowable. What *is* knowable is that the unchanged
 * prefix and suffix kept their formatting — matching those and re-styling only
 * the middle means editing a typo in a sentence no longer flattens the bold
 * word next to it, which is what collapsing to a single run used to do.
 */
export function reconcileText(runs: TextRun[], next: string): TextRun[] {
  const previous = runsText(runs);
  if (previous === next) return runs;
  if (runs.length === 0) return [{ ...EMPTY, text: next }];

  let prefix = 0;
  const maxPrefix = Math.min(previous.length, next.length);
  while (prefix < maxPrefix && previous[prefix] === next[prefix]) prefix++;

  let suffix = 0;
  const maxSuffix = Math.min(previous.length - prefix, next.length - prefix);
  while (
    suffix < maxSuffix &&
    previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix++;
  }

  const head = sliceRuns(runs, 0, prefix);
  const tail = sliceRuns(runs, previous.length - suffix, previous.length);
  const middle = next.slice(prefix, next.length - suffix);

  // The inserted text inherits from the run at the insertion point, which is
  // what a user expects when typing inside or immediately after styled text.
  const anchor =
    runAt(runs, Math.max(0, prefix - 1)) ?? runs[0] ?? EMPTY;

  const rebuilt = [
    ...head,
    ...(middle ? [{ ...anchor, text: middle }] : []),
    ...tail,
  ];
  return normaliseRuns(rebuilt);
}

/** The runs covering [start, end), clipped to those bounds. */
export function sliceRuns(
  runs: TextRun[],
  start: number,
  end: number,
): TextRun[] {
  if (end <= start) return [];

  const out: TextRun[] = [];
  let seen = 0;

  for (const run of runs) {
    const runStart = seen;
    const runEnd = seen + run.text.length;
    seen = runEnd;
    if (runEnd <= start || runStart >= end) continue;

    const from = Math.max(0, start - runStart);
    const to = Math.min(run.text.length, end - runStart);
    out.push({ ...run, text: run.text.slice(from, to) });
  }
  return out;
}

function runAt(runs: TextRun[], offset: number): TextRun | null {
  let seen = 0;
  for (const run of runs) {
    const end = seen + run.text.length;
    if (offset >= seen && offset < end) return run;
    seen = end;
  }
  return runs[runs.length - 1] ?? null;
}

/** A stable identity for a run list, used to decide when to rewrite the DOM. */
export const runsSignature = (runs: TextRun[]): string =>
  runs
    .map(
      (r) =>
        `${r.text.length}:${r.bold ? 1 : 0}${r.italic ? 1 : 0}:${r.sizeRatio}:${r.color ?? ""}:${r.href ?? ""}`,
    )
    .join("|");
