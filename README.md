# Reflow

Upload any text-based PDF. It comes back as an **editable document that keeps
its original look** — fonts, sizes, colours, alignment, indentation and spacing
— which you can then refit to any number of pages and export.

## The hard part

"PDF to editable" tools generally pick one of two losing strategies:

- **Absolute positioning.** Every run is pinned at its original x/y. Looks
  identical, but nothing reflows — you cannot edit a sentence or refit to two
  pages, because there is no layout, only coordinates.
- **Plain text extraction.** Reflows fine, looks nothing like the source,
  because every visual attribute was thrown away on import.

Reflow does neither. Extraction reconstructs a *flowing* document in which each
block carries the visual attributes actually observed in the PDF. It reflows
like a document and looks like the original.

```
PDF ──▶ positioned runs ──▶ lines ──▶ styled blocks ──▶ measured ──▶ paginate()
                                                                        │
                                            ┌───────────────────────────┴──────┐
                                            ▼                                  ▼
                                      editable canvas                 Puppeteer /print
                                                                (renders the SAME layout,
                                                                 never recomputes breaks)
```

## Fidelity: what is preserved

| Attribute | How |
|---|---|
| Font size | Read per run in points, kept exact |
| Font family | Mapped to the nearest curated web font by category (serif / sans / mono) |
| Weight | Numeric (400–700), read from the real font name behind pdf.js's opaque subset keys |
| Italic | From font name, plus text-matrix skew for synthetic italics |
| Colour | Walked from the graphics operator list, matched to runs by draw order |
| Alignment | Inferred from line edges: left, centre, right, justified |
| Indentation | Measured against the document's modal text margin |
| Spacing | Real gaps between blocks, in points |
| Page size | The source's own media box |
| Margins | Measured per page; left and right independently (see below) |

Two heuristics do most of the work, and both are *measured* rather than assumed:

**Paragraph breaks come from the document's own leading.** A fixed multiple of
font size does not work — real leading lands anywhere between 1.1x and 1.6x, and
a threshold sitting on the actual value splits every wrapped line into its own
block. Reflow takes the mode of observed line gaps and calibrates to it.

**List detection is geometric, not textual.** Chrome and many other generators
draw list markers as graphics, so the bullet glyph never reaches the text layer
at all. A block indented past the body margin is the reliable signal — but only
for left-aligned text, since centring indents a line too.

**Wrapped list items stay in one piece.** The two generic splitting rules both
misfire on lists: a hanging indent puts continuation lines *further* right than
the marker, and a first line that stops short of the margin looks like a
finished paragraph. Either one turns the second half of a sentence into its own
bullet. Continuations are recognised by tight leading (bounded both against the
document's modal gap and absolutely, at 1.9x the type size) plus indent depth.

**The bottom margin cannot be measured — only bounded.** A paginated PDF never
reveals it: page breaks leave slack, so the last line of a page stops somewhere
above the margin, and taking the largest observed gap inflates it by a
centimetre or more. That shrinks the content box on *every* page, and a document
that filled two pages in the original spills onto a third. The top margin, by
contrast, is exact — content always begins at it. So the bottom is measured at
its tightest across pages and then bounded by the top, on the near-universal
convention that a document's bottom margin is no larger than its top.

**Left and right margins are measured separately** — documents are often
asymmetric, and it is the content *width* that decides where every line wraps.
The right margin, though, is only observable when lines actually reach it. In
ragged-right text they do not, so the widest line is a lower bound on the column
and the slack beyond it is not margin at all. Where several lines share a right
edge, that edge is trusted; otherwise the left margin is mirrored. Getting this
wrong narrows the column and wraps every paragraph earlier — the same failure as
an over-measured bottom margin, in the other axis.

**Markers are stripped whenever one is rendered.** A block classified as a list
item draws its own bullet, so any literal marker left in its text prints beside
it — the "• •" double-bullet bug. Stripping is therefore tied to *rendering a
marker*, not to how the block came to be classified. The marker set includes the
private-use codepoints (U+F0B7 and friends) that Word and similar tools produce
by drawing bullets from Symbol or Wingdings, which have no real Unicode mapping.

**A lone indented block is not a list.** Lists come in groups, so an indent only
signals one when other blocks share it. Otherwise a centred contact line or a
pull quote acquires a bullet of its own.

**Weight survives font subsetting.** `getTextContent` reports fonts as opaque
keys like `g_d0_f1` with `fontFamily: "serif"` and no weight information at all,
so every heading in a Chrome-generated PDF imports as regular. The real name
("Georgia-Bold") is only reachable through `commonObjs`.

## Inline formatting

Selecting text on the page brings up a toolbar for bold, italic, size and
clearing — applied to **the selected characters only**, so one word of a line
can be bolded without touching the rest.

The block's text is a sequence of runs, each with its own weight, slant, size
and colour. Formatting splits runs at the selection boundaries and patches only
the pieces inside it; adjacent runs that end up identical are merged again, so
runs cannot fragment indefinitely as you format and unformat overlapping ranges.

Plain-text edits are *reconciled* rather than replaced. Only the new string is
known, so the styling of the changed region is genuinely unknowable — but the
unchanged prefix and suffix are not. Matching those and re-styling only the
middle means fixing a typo beside a bold word no longer flattens it.

The toolbar anchors to the selection rather than living in the side panel,
because clicking anything outside the page clears the selection before the click
lands. It suppresses `mousedown` for the same reason.

## Controls

Two levels, because the document has two levels:

- **Per block** — select any block on the page for alignment, weight (Regular /
  Medium / Semibold / Bold), italic, colour, size, indent, font, and space above
  and below. These are per-block properties measured from the source: a document
  has a centred title, justified body and left-aligned captions.
- **Globally** — type scale, line height, letter spacing, block spacing, margins,
  plus overrides for font, colour, weight and alignment.

Two neighbouring blocks both describe the same physical gap, so the larger of
`space below` and the next block's `space above` wins rather than the two being
summed. Adding them would double any gap the user set on one side, and would
make the result depend on which of the two neighbours they happened to edit —
the same reasoning behind CSS margin collapsing.

Global controls *shift* rather than replace. The weight control moves every
block by ±100–200, so a 400 body and 700 heading stay 300 apart instead of
collapsing to one weight. Alignment and colour overrides default to "Original",
and setting one never destroys the per-block value underneath — clear it and the
source's own alignment comes straight back.

## Matching the source's page count

The rebuild is expected to land on the same number of pages as the original.
When it does not — substituted fonts run a little wider, and the bottom margin
can only be bounded — the gentlest adjustment that restores the original
pagination is applied once on import, announced in a banner, and undoable in one
click. If nothing within the legibility floors fits, nothing is applied and the
overflow bar explains the shortfall instead.

This is the one place the app changes something without being asked, and the
reasoning is that matching the original is the product's promise rather than a
user preference: leaving a two-page document rendered across three pages with a
warning would be leaving the job half done.

## Refitting

Overflow is a *number*, not a boolean: the exact deficit beyond the target,
reported in lines. Auto-fit then searches a bounded ladder — spacing, leading,
type scale, margins — and presents the options that fit, ranked by how little
they disturb the original. **The user picks.** Nothing is applied silently, and
nothing goes below 78% type scale or 8mm margins at any cost.

Because the theme *scales* the source's own values rather than replacing them,
a document squeezed from 3 pages to 2 keeps its internal heading/body size
relationships. It still looks like the document it came from, just tighter.

## Export

Pagination happens **once, on the client, and is frozen**. The export path
receives the computed layout as data; headless Chrome only *renders* it and is
never in a position to derive its own breaks. Even if its font metrics drifted
from the user's browser, page breaks could not move. WYSIWYG is structural, not
aspirational — and `tests/fidelity.test.ts` enforces it by comparing the text of
each individual exported page against the corresponding on-screen page.

Output is real vector text with embedded fonts: selectable, searchable, not a
rasterised screenshot.

## Architecture

| Module | Role |
|---|---|
| `src/schema/document.ts` | Block model + theme. Structured JSON is the source of truth. |
| `src/import/extract.ts` | PDF → positioned runs with size, font, weight, colour |
| `src/import/blocks.ts` | Runs → lines → styled blocks. All pure, all unit-tested. |
| `src/layout/paginate.ts` | Pure function: atoms + heights → page assignment. No DOM. |
| `src/layout/measure.tsx` | Real laid-out heights, offscreen, gated on font loading |
| `src/layout/autofit.ts` | Bounded search for themes that fit. Proposes; never applies. |
| `src/render/BlockView.tsx` | One component shared by measurement, screen and print |
| `src/server/pdf.ts` | Puppeteer prints the frozen layout |

### Decisions worth knowing

**Units are points, not pixels.** pdf.js reports every coordinate at scale 1 in
PDF points. Converting as though they were CSS pixels makes the whole document
1.33x too large — a bug that is invisible until you measure the output.

**Gaps are never CSS margins.** Every gap is an explicit number rendered as a
spacer. Margin collapsing would make heights non-additive and turn pagination
into a simulation of the CSS box model instead of arithmetic.

**Measurement bypasses the React reconciler.** It renders `BlockView` to static
markup and injects it, so the DOM exists in the same synchronous tick. Going
through a React root needs `flushSync`, which React refuses to honour from
render or an effect — measurement then commits a tick late, every block reads as
unmeasured, and the document silently paginates to one empty page.

**Nothing is measured before fonts load.** Measuring against fallback metrics
and reflowing afterwards is the nastiest pagination bug there is: breaks land,
then silently move.

## Tests

```bash
pnpm test            # 103 unit tests — pure, no browser, fast
pnpm test:fidelity   # 15 end-to-end tests, including page-count parity (needs dev server on :3947)
pnpm test:all
```

The end-to-end suite generates real multi-page PDFs, uploads them through the
actual UI, and verifies extraction, export and page-count parity. One fixture is
deliberately dense: slack hides margin errors, because a document with a
half-empty last page lands on the right page count even when every page is a
centimetre too short.

## Running

```bash
pnpm install
pnpm puppeteer browsers install chrome   # needed for PDF export
pnpm dev
```

## Limits

- **Text-based PDFs only.** Scanned images have no text layer and need OCR first;
  the app detects this and says so rather than producing an empty document.
- **Single-column flow.** Multi-column and table-heavy layouts reconstruct as
  linear flow. The block model has a `table-row` type reserved for this.
- **Images and vector graphics are not carried over** — text only.
- **Editing a block collapses it to one run,** so mixed bold/italic within a
  single edited paragraph is lost on that block. Untouched blocks keep theirs.
- No persistence or auth; documents live in browser memory for the session.
