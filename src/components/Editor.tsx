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
  const [scale, setScale] = useState(0.85);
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
    if (layout.pagination.pageCount <= target) {
      autoFitAttempted.current = true;
      return;
    }

    autoFitAttempted.current = true;
    startComputing(() => {
      const best = findAutoFitCandidates(
        doc.theme,
        target,
        (theme) => evaluate(theme).pagination,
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
      <header className="editor-header flex h-16 shrink-0 items-center gap-3 border-b border-[var(--line)] px-5">
        <button
          type="button"
          onClick={onClose}
          title="Open a different PDF"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-faint)] transition hover:bg-slate-100 hover:text-[var(--ink)]"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        <div className="min-w-0">
          <input
            value={doc.title}
            onChange={(e) => setDoc((d) => ({ ...d, title: e.target.value }))}
            className="w-56 truncate rounded-md px-1.5 py-0.5 text-[15px] font-medium outline-none transition hover:bg-slate-50 focus:bg-slate-50"
          />
          <p className="px-1.5 text-[11px] text-[var(--ink-faint)]">
            {doc.blocks.length} blocks · from {doc.source.pageCount} page
            {doc.source.pageCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="mx-2 h-6 w-px bg-[var(--line)]" />

        {sourceFile && <div className="mode-switch" aria-label="Preview mode">
          <button type="button" onClick={() => setViewMode("original")} className={viewMode === "original" ? "active" : ""}>Original design</button>
          <button type="button" onClick={() => setViewMode("edit")} className={viewMode === "edit" ? "active" : ""}>Edit text</button>
        </div>}

        <label className="flex items-center gap-2 text-[13px] text-[var(--ink-soft)]">
          Fit to
          <select
            value={doc.targetPages}
            onChange={(e) =>
              setDoc((d) => ({ ...d, targetPages: Number(e.target.value) }))
            }
            className="rounded-lg border border-[var(--line)] bg-white px-2 py-1.5 text-[13px]"
          >
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n} page{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-[13px] text-[var(--ink-soft)]">
          Paper
          <select
            value={doc.pageSize}
            onChange={(e) =>
              setDoc((d) => ({
                ...d,
                pageSize: e.target.value as PdfDoc["pageSize"],
              }))
            }
            className="rounded-lg border border-[var(--line)] bg-white px-2 py-1.5 text-[13px]"
          >
            <option value="SOURCE">Original</option>
            <option value="A4">A4</option>
            <option value="LETTER">Letter</option>
          </select>
        </label>

        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-2 py-1">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.35, s - 0.1))}
              className="px-1 text-[var(--ink-faint)] hover:text-[var(--ink)]"
            >
              −
            </button>
            <span className="w-9 text-center font-mono text-[11px] tabular-nums text-[var(--ink-soft)]">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2, s + 0.1))}
              className="px-1 text-[var(--ink-faint)] hover:text-[var(--ink)]"
            >
              +
            </button>
          </div>

          {sourceFile && viewMode === "edit" && (
            <button
              type="button"
              onClick={() => setCompare((c) => !c)}
              className={`rounded-lg border px-3 py-1.5 text-[13px] font-medium transition ${
                compare
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink-faint)]"
              }`}
            >
              Compare
            </button>
          )}

          <button
            type="button"
            onClick={viewMode === "original" ? downloadOriginal : exportPdf}
            disabled={viewMode === "edit" && (!layout || exporting)}
            className="export-button rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition disabled:opacity-40"
          >
            {viewMode === "original" ? "Download original" : exporting ? "Exporting…" : "Export edited PDF"}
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
          <main className="min-h-0 flex-1 overflow-hidden">
            <OriginalView file={sourceFile} scale={scale} embedded />
          </main>
        ) : <main className="canvas-bg min-h-0 flex-1 overflow-auto p-10">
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

        {viewMode === "edit" && <aside className="inspector-panel flex w-[300px] shrink-0 flex-col overflow-auto border-l border-[var(--line)] bg-white">
          {selectedBlock ? (
            <BlockControls
              block={selectedBlock}
              theme={doc.theme}
              onStyle={(patch) => setBlockStyle(selectedBlock.id, patch)}
              onToggleHidden={() => toggleBlock(selectedBlock.id)}
              onClear={() => setSelected(null)}
            />
          ) : (
            <p className="border-b border-[var(--line)] px-5 py-4 text-[12px] leading-relaxed text-[var(--ink-faint)]">
              Click any text on the page to edit it in place, or select a block
              to hide it.
            </p>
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
