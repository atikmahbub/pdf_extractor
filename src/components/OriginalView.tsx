"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Renders the source PDF with pdf.js onto canvases.
 *
 * The obvious alternative -- an <iframe> pointing at a blob URL -- delegates to
 * whatever PDF viewer the browser happens to ship, which is not guaranteed to
 * exist (headless Chrome has none) and cannot be zoom-matched to the rebuilt
 * document beside it. Rendering it ourselves makes the comparison reliable and
 * lets both sides share a scale.
 */

interface Props {
  file: File;
  /** Matches the editor's zoom so the two sides line up visually. */
  scale: number;
  embedded?: boolean;
}

export function OriginalView({ file, scale, embedded = false }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setState("loading");
      try {
        // The legacy build, same as the server uses: it is the variant that
        // ships type declarations, and it runs in browsers perfectly well.
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        // The worker is vendored into /public by a postinstall step, so it is
        // served from our own origin rather than a CDN the CSP would block.
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const data = new Uint8Array(await file.arrayBuffer());
        const doc = await pdfjs.getDocument({ data }).promise;
        if (cancelled) return;

        const host = hostRef.current;
        if (!host) return;
        host.innerHTML = "";
        setPageCount(doc.numPages);

        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          if (cancelled) return;

          // Render at device resolution, then size down in CSS, so the
          // reference stays sharp on high-DPI screens.
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale: scale * dpr });

          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / dpr}px`;
          canvas.style.height = `${viewport.height / dpr}px`;
          canvas.style.background = "#fff";
          canvas.style.borderRadius = "2px";
          canvas.style.boxShadow = "0 12px 32px -8px rgba(15,23,42,.18)";
          canvas.style.marginBottom = "28px";

          const ctx = canvas.getContext("2d");
          if (!ctx) continue;

          host.appendChild(canvas);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          if (cancelled) return;
        }

        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [file, scale]);

  return (
    // `h-full` matters: embedded, this sits inside a plain `overflow-hidden`
    // main rather than a flex container, so `flex-1` alone leaves the root
    // auto-height. It then grows past the viewport and the parent clips it,
    // making the inner scroller unreachable and the document unscrollable.
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {!embedded && <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--line)] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--ink-faint)]">
          Original
        </span>
        {state === "ready" && (
          <span className="text-[11px] text-[var(--ink-faint)]">
            {pageCount} page{pageCount === 1 ? "" : "s"}
          </span>
        )}
      </div>}

      <div className={`canvas-bg min-h-0 flex-1 overflow-auto ${embedded ? "p-10" : "p-6"}`}>
        {state === "loading" && (
          <p className="text-center text-[12px] text-[var(--ink-faint)]">
            Rendering original…
          </p>
        )}
        {state === "error" && (
          <p className="text-center text-[12px] text-rose-700">
            Could not render the original file.
          </p>
        )}
        <div ref={hostRef} className="flex flex-col items-center" />
      </div>
    </div>
  );
}
