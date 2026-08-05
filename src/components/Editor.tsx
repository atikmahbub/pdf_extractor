"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { DocCanvas } from "./DocCanvas";
import { Inspector } from "./Inspector";
import { FitBar } from "./FitBar";
import { OriginalView } from "./OriginalView";
import { BlockControls } from "./BlockControls";
import { applyRunStyle, reconcileText, type RunPatch } from "@/editor/runs";
import { useLayout, type DocLayout } from "@/layout/useLayout";
import {
  findAutoFitCandidates,
  findTrimSuggestions,
  type AutoFitCandidate,
} from "@/layout/autofit";
import {
  blockText,
  type BlockStyle,
  type PdfDoc,
  type Theme,
} from "@/schema/document";

declare global {
  interface Window {
    __EXPORT_PAYLOAD__?: { doc: PdfDoc; layout: DocLayout };
  }
}

interface Props {
  initialDoc: PdfDoc;
  sourceFile: File | null;
  onClose: () => void;
}

export function Editor({ initialDoc, sourceFile, onClose }: Props) {
  const [doc, setDoc] = useState<PdfDoc>(initialDoc);
  const originalTheme = useRef<Theme>(initialDoc.theme);
  const [scale, setScale] = useState(1);
  const canvasRef = useRef<HTMLElement>(null);
  const initialZoomApplied = useRef(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<AutoFitCandidate[]>([]);
  const [computing, startComputing] = useTransition();
  const [compare, setCompare] = useState(false);
  const [viewMode, setViewMode] = useState<"original" | "edit">(
    initialDoc.source.hasRichGraphics ? "original" : "edit",
  );
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoFit, setAutoFit] = useState<string | null>(null);
  const autoFitAttempted = useRef(false);

  const { layout, ready, evaluate } = useLayout(doc);

  const fitCanvas = useCallback(() => {
    const host = canvasRef.current;
    if (!host || !layout) return;
    const horizontalRoom = host.clientWidth - 96;
    const verticalRoom = host.clientHeight - 72;
    const widthScale = horizontalRoom / layout.pageBox.pageWidth;
    const heightScale = verticalRoom / layout.pageBox.pageHeight;
    // Prefer a readable width fit. On shorter screens, avoid opening with most
    // of the page below the fold, but never shrink to an unusable thumbnail.
    const fitted = Math.min(widthScale, Math.max(heightScale, widthScale * 0.82));
    setScale(Math.max(0.45, Math.min(1.2, fitted)));
  }, [layout]);

  useEffect(() => {
    if (!ready || !layout || initialZoomApplied.current) return;
    initialZoomApplied.current = true;
    requestAnimationFrame(fitCanvas);
  }, [ready, layout, fitCanvas]);

  // Exposed for the fidelity test, which asserts the exported PDF matches the
  // canvas. It publishes the exact object the export sends -- anything else and
  // the test would be verifying a fiction.
  useEffect(() => {
    if (layout) window.__EXPORT_PAYLOAD__ = { doc, layout };
  }, [doc, layout]);

  const setTheme = useCallback((patch: Partial<Theme>) => {
    setDoc((d) => ({ ...d, theme: { ...d.theme, ...patch } }));
    setCandidates([]);
  }, []);

  const resetTheme = useCallback(() => {
    setDoc((d) => ({ ...d, theme: originalTheme.current }));
    setCandidates([]);
  }, []);

  const themeDirty =
    JSON.stringify(doc.theme) !== JSON.stringify(originalTheme.current);

  const editText = useCallback((blockId: string, text: string) => {
    setDoc((d) => ({
      ...d,
      blocks: d.blocks.map((b) =>
        // Reconciled rather than replaced: matching the unchanged prefix and
        // suffix keeps inline formatting alive, so fixing a typo next to a
        // bold word no longer flattens it.
        b.id === blockId ? { ...b, runs: reconcileText(b.runs, text) } : b,
      ),
    }));
  }, []);

  const formatRange = useCallback(
    (blockId: string, start: number, end: number, patch: RunPatch) => {
      setDoc((d) => ({
        ...d,
        blocks: d.blocks.map((b) =>
          b.id === blockId
            ? { ...b, runs: applyRunStyle(b.runs, start, end, patch) }
            : b,
        ),
      }));
    },
    [],
  );

  const setBlockStyle = useCallback(
    (blockId: string, patch: Partial<BlockStyle>) => {
      setDoc((d) => ({
        ...d,
        blocks: d.blocks.map((b) =>
          b.id === blockId ? { ...b, style: { ...b.style, ...patch } } : b,
        ),
      }));
    },
    [],
  );

  const toggleBlock = useCallback((blockId: string) => {
    setDoc((d) => ({
      ...d,
      blocks: d.blocks.map((b) =>
        b.id === blockId ? { ...b, hidden: !b.hidden } : b,
      ),
    }));
  }, []);

  const insertBlock = useCallback(
    (blockId: string, position: "above" | "below") => {
      const id = `block-${crypto.randomUUID()}`;
      setDoc((current) => {
        const index = current.blocks.findIndex((block) => block.id === blockId);
        if (index < 0) return current;

        const selectedBlock = current.blocks[index];
        const nearbyBody = current.blocks
          .slice()
          .sort(
            (a, b) =>
              Math.abs(current.blocks.indexOf(a) - index) -
              Math.abs(current.blocks.indexOf(b) - index),
          )
          .find((block) => block.type === "paragraph");
        const reference = nearbyBody ?? selectedBlock;
        const newBlock = {
          id,
          type: "paragraph" as const,
          runs: [
            {
              text: "New text block",
              bold: false,
              italic: false,
              sizeRatio: 1,
              color: reference.style.color,
            },
          ],
          style: {
            ...reference.style,
            fontWeight: 400,
            italic: false,
            spaceBeforePt: 4,
            spaceAfterPt: 0,
          },
          hidden: false,
          sourcePage: selectedBlock.sourcePage,
        };
        const insertAt = position === "above" ? index : index + 1;
        const blocks = [...current.blocks];
        blocks.splice(insertAt, 0, newBlock);
        return { ...current, blocks };
      });
      setSelected(id);
    },
    [],
  );

  const atomText = useCallback(
    (id: string) => {
      const b = doc.blocks.find((x) => x.id === id);
      return b ? blockText(b) : null;
    },
    [doc.blocks],
  );

  const trims = useMemo(
    () =>
      layout
        ? findTrimSuggestions(layout.pagination, atomText, doc.targetPages)
        : [],
    [layout, atomText, doc.targetPages],
  );

  const requestAutoFit = useCallback(() => {
    if (!evaluate) return;
    startComputing(() => {
      setCandidates(
        findAutoFitCandidates(
          doc.theme,
          doc.targetPages,
          (theme) => evaluate(theme).pagination,
        ),
      );
    });
  }, [evaluate, doc.theme, doc.targetPages]);

  /**
   * On import, bring the reproduction back onto the source's own page count.
   *
   * Matching the original is the product's promise, not a user preference, so
   * doing nothing and showing an overflow warning would be leaving the job
   * half done. A rebuild lands long for reasons the user had no hand in --
   * substituted fonts are a little wider, and the source's bottom margin can
   * only be bounded, never measured -- so the gentlest adjustment that
   * restores the original pagination is applied once, announced, and undoable.
   * If nothing in the ladder fits, the overflow bar is left to explain why.
   */
  useEffect(() => {
    if (autoFitAttempted.current) return;
    if (!layout || !evaluate) return;

    const target = doc.source.pageCount;
    if (target < 1 || doc.blocks.length === 0) return;
    const sourcePageById = new Map(
      doc.blocks.map((block) => [block.id, block.sourcePage]),
    );
    const keepsSourceBoundaries = (pagination: DocLayout["pagination"]) =>
      pagination.pageCount <= target &&
      pagination.pages.every((page) =>
        page.placements.every(
          (placement) =>
            page.index <= (sourcePageById.get(placement.atomId) ?? page.index),
        ),
      );

    if (keepsSourceBoundaries(layout.pagination)) {
      autoFitAttempted.current = true;
      return;
    }

    autoFitAttempted.current = true;
    startComputing(() => {
      const best = findAutoFitCandidates(
        doc.theme,
        target,
        (theme) => evaluate(theme).pagination,
        keepsSourceBoundaries,
      ).find((c) => c.fits);

      if (best) {
        setDoc((d) => ({ ...d, theme: best.theme }));
        setAutoFit(best.label.toLowerCase());
      }
    });
  }, [layout, evaluate, doc.source.pageCount, doc.blocks.length, doc.theme]);

  const exportPdf = useCallback(async () => {
    if (!layout) return;
    setExporting(true);
    try {
      // The already-computed layout travels to the server. Headless Chrome
      // renders it verbatim rather than re-deriving breaks, so the PDF cannot
      // disagree with what is on screen.
      const res = await fetch("/api/export/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ doc, layout }),
      });
      if (!res.ok) {
        setError(`Export failed: ${(await res.json()).error ?? res.status}`);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${doc.title || "document"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }, [doc, layout]);

  const downloadOriginal = useCallback(() => {
    if (!sourceFile) return;
    const url = URL.createObjectURL(sourceFile);
    const a = document.createElement("a");
    a.href = url;
    a.download = sourceFile.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [sourceFile]);

  const selectedBlock = doc.blocks.find((b) => b.id === selected);

  return (
    <div className="editor-shell flex h-screen flex-col bg-[var(--surface)]">
      <header className="editor-header flex h-[72px] shrink-0 items-center gap-4 border-b border-white/70 px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-[linear-gradient(145deg,#7567ff,#4f46d8)] text-white shadow-[0_8px_20px_-8px_rgba(79,70,229,.75)]">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/></svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[var(--ink)]">Reflow</span>
              <span className="h-3 w-px bg-slate-200" />
              <input
                value={doc.title}
                onChange={(event) => setDoc((current) => ({ ...current, title: event.target.value }))}
                className="w-40 truncate rounded-md bg-transparent px-1 py-0.5 text-[13px] font-medium text-[var(--ink-soft)] outline-none transition hover:bg-white/70 focus:bg-white sm:w-52"
                title="Rename document"
              />
            </div>
            <p className="px-1 text-[10.5px] text-[var(--ink-faint)]">
              {doc.blocks.length} editable blocks · {doc.source.pageCount} source page{doc.source.pageCount === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        {sourceFile && (
          <div className="mode-switch ml-1" aria-label="Preview mode">
            <button type="button" onClick={() => setViewMode("original")} className={viewMode === "original" ? "active" : ""}>Original</button>
            <button type="button" onClick={() => setViewMode("edit")} className={viewMode === "edit" ? "active" : ""}>Edit</button>
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onClose} className="toolbar-button hidden sm:flex" title="Discard this document and open another PDF">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14"/></svg>
            <span>New PDF</span>
          </button>

          <div className="zoom-control hidden items-center md:flex">
            <button type="button" onClick={() => setScale((current) => Math.max(0.35, current - 0.1))} aria-label="Zoom out">−</button>
            <button type="button" onClick={fitCanvas} className="zoom-value" title="Fit page to workspace">{Math.round(scale * 100)}%</button>
            <button type="button" onClick={() => setScale((current) => Math.min(2, current + 0.1))} aria-label="Zoom in">+</button>
          </div>

          <div className="toolbar-select hidden lg:flex">
            <span>Pages</span>
            <select value={doc.targetPages} onChange={(event) => setDoc((current) => ({ ...current, targetPages: Number(event.target.value) }))}>
              {[1, 2, 3, 4, 5, 6, 8, 10].map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </div>

          <div className="toolbar-select hidden xl:flex">
            <span>Paper</span>
            <select value={doc.pageSize} onChange={(event) => setDoc((current) => ({ ...current, pageSize: event.target.value as PdfDoc["pageSize"] }))}>
              <option value="SOURCE">Original</option>
              <option value="A4">A4</option>
              <option value="LETTER">Letter</option>
            </select>
          </div>

          {sourceFile && viewMode === "edit" && (
            <button
              type="button"
              onClick={() => setCompare((c) => !c)}
              className={`toolbar-button ${
                compare
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                  : ""
              }`}
            >
              Compare
            </button>
          )}

          <button
            type="button"
            onClick={viewMode === "original" ? downloadOriginal : exportPdf}
            disabled={viewMode === "edit" && (!layout || exporting)}
            className="export-button rounded-[11px] px-4 py-2.5 text-[12px] font-semibold text-white transition disabled:opacity-40"
          >
            {viewMode === "original" ? "Download" : exporting ? "Exporting…" : "Export PDF"}
          </button>
        </div>
      </header>

      {autoFit && (
        <div className="flex items-center gap-3 border-b border-sky-200 bg-sky-50 px-4 py-2 text-[12.5px] text-sky-900">
          <span className="flex-1">
            Fitted back to the original {doc.source.pageCount} page
            {doc.source.pageCount === 1 ? "" : "s"} using {autoFit} adjustments —
            the rebuild ran slightly long.
          </span>
          <button
            type="button"
            onClick={() => {
              resetTheme();
              setAutoFit(null);
            }}
            className="rounded px-2 font-medium hover:bg-sky-100"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={() => setAutoFit(null)}
            className="rounded px-2 hover:bg-sky-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-900">
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded px-2 hover:bg-amber-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {viewMode === "edit" && layout && (
        <FitBar
          layout={layout}
          targetPages={doc.targetPages}
          candidates={candidates}
          trims={trims}
          computing={computing}
          onRequestAutoFit={requestAutoFit}
          onApply={(theme) => {
            setDoc((d) => ({ ...d, theme }));
            setCandidates([]);
          }}
          onFocus={setSelected}
        />
      )}

      <div className="flex min-h-0 flex-1">
        {viewMode === "original" && sourceFile ? (
          <main ref={canvasRef} className="min-h-0 flex-1 overflow-hidden">
            <OriginalView file={sourceFile} scale={scale} embedded />
          </main>
        ) : <main ref={canvasRef} className="canvas-bg min-h-0 flex-1 overflow-auto p-8 lg:p-10">
          {!ready && (
            <p className="text-center text-[13px] text-[var(--ink-faint)]">
              Preparing fonts…
            </p>
          )}
          {ready && layout && (
            <DocCanvas
              layout={layout}
              theme={doc.theme}
              targetPages={doc.targetPages}
              scale={scale}
              selectedId={selected}
              onSelect={setSelected}
              onEditText={editText}
              onFormatRange={formatRange}
            />
          )}
        </main>}

        {compare && sourceFile && (
          <div className="flex w-[42%] min-w-[340px] flex-col border-l border-[var(--line)]">
            <OriginalView file={sourceFile} scale={scale} />
          </div>
        )}

        {viewMode === "edit" && <aside className="inspector-panel flex w-[310px] shrink-0 flex-col overflow-auto border-l border-white/80 bg-white/90 backdrop-blur-xl">
          {selectedBlock ? (
            <BlockControls
              block={selectedBlock}
              theme={doc.theme}
              onStyle={(patch) => setBlockStyle(selectedBlock.id, patch)}
              onToggleHidden={() => toggleBlock(selectedBlock.id)}
              onInsertAbove={() => insertBlock(selectedBlock.id, "above")}
              onInsertBelow={() => insertBlock(selectedBlock.id, "below")}
              onClear={() => setSelected(null)}
            />
          ) : (
            <div className="m-4 rounded-2xl border border-indigo-100 bg-[linear-gradient(145deg,#f8f7ff,#f1f6ff)] p-4">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white text-indigo-500 shadow-sm ring-1 ring-indigo-100">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m4 4 7.5 16 2.2-6.3L20 11.5 4 4Z"/></svg>
              </div>
              <p className="text-[12px] font-semibold text-slate-700">Edit directly on the page</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">Click any text block to reveal its controls, then type right in the document.</p>
            </div>
          )}

          <Inspector
            doc={doc}
            onTheme={setTheme}
            onReset={resetTheme}
            dirty={themeDirty}
          />
        </aside>}
      </div>
    </div>
  );
}
