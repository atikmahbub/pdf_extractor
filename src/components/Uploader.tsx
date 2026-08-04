"use client";

import { useCallback, useRef, useState } from "react";
import { PdfDoc } from "@/schema/document";

interface Props {
  onLoaded: (doc: PdfDoc, file: File) => void;
}

type State =
  | { status: "idle" }
  | { status: "reading"; name: string }
  | { status: "error"; message: string };

export function Uploader({ onLoaded }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(
    async (file: File) => {
      setState({ status: "reading", name: file.name });

      const form = new FormData();
      form.append("file", file);

      try {
        const res = await fetch("/api/import/pdf", {
          method: "POST",
          body: form,
        });
        const json = await res.json();

        if (!res.ok) {
          setState({ status: "error", message: json.error ?? "Import failed" });
          return;
        }

        const parsed = PdfDoc.safeParse(json.doc);
        if (!parsed.success) {
          setState({
            status: "error",
            message: "The extracted document was malformed.",
          });
          return;
        }
        onLoaded(parsed.data, file);
      } catch {
        setState({
          status: "error",
          message: "Could not reach the server. Check your connection.",
        });
      }
    },
    [onLoaded],
  );

  const busy = state.status === "reading";

  return (
    <div className="canvas-bg flex min-h-screen flex-col items-center justify-center px-6">
      <div className="rise w-full max-w-xl">
        <div className="mb-10 text-center">
          <div className="mb-5 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-lg shadow-indigo-500/25">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M9 13h6M9 17h4" />
            </svg>
          </div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[var(--ink)]">
            Reflow
          </h1>
          <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-[var(--ink-soft)]">
            Drop in a PDF. We rebuild it as an editable document that keeps its
            original look — then you can refit it to any number of pages.
          </p>
        </div>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (busy) return;
            const f = e.dataTransfer.files[0];
            if (f) upload(f);
          }}
          className={`relative flex h-56 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed bg-white/70 backdrop-blur transition-all ${
            dragging
              ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-lg shadow-indigo-500/10"
              : "border-[var(--line)] hover:border-[var(--ink-faint)] hover:bg-white"
          } ${busy ? "pointer-events-none" : ""}`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = "";
            }}
          />

          {busy ? (
            <div className="flex flex-col items-center gap-3 px-8 text-center">
              <div className="sweep relative h-1 w-40 overflow-hidden rounded-full bg-[var(--line)]" />
              <p className="text-sm font-medium text-[var(--ink)]">
                Reading {state.name}
              </p>
              <p className="text-xs text-[var(--ink-faint)]">
                Extracting text, fonts, colours and layout
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-8 text-center">
              <svg
                viewBox="0 0 24 24"
                className="mb-1 h-8 w-8 text-[var(--ink-faint)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 16V4m0 0L8 8m4-4 4 4" />
                <path d="M20 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2" />
              </svg>
              <p className="text-[15px] font-medium text-[var(--ink)]">
                Drop a PDF here
              </p>
              <p className="text-[13px] text-[var(--ink-faint)]">
                or click to browse · up to 20MB
              </p>
            </div>
          )}
        </label>

        {state.status === "error" && (
          <div className="rise mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
            <svg
              viewBox="0 0 24 24"
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-500"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
            </svg>
            <div className="flex-1">
              <p className="text-sm text-rose-900">{state.message}</p>
              <button
                type="button"
                onClick={() => setState({ status: "idle" })}
                className="mt-1 text-xs font-medium text-rose-700 underline underline-offset-2"
              >
                Try another file
              </button>
            </div>
          </div>
        )}

        <ul className="mt-8 grid grid-cols-3 gap-3 text-center">
          {[
            ["Keeps the look", "Fonts, sizes, colour and alignment"],
            ["Fits any length", "Refit to 1, 2 or 3 pages"],
            ["Exports exactly", "The PDF matches the preview"],
          ].map(([title, sub]) => (
            <li
              key={title}
              className="rounded-xl border border-[var(--line)] bg-white/60 px-3 py-3"
            >
              <p className="text-[13px] font-medium text-[var(--ink)]">{title}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-faint)]">
                {sub}
              </p>
            </li>
          ))}
        </ul>

        <p className="mt-6 text-center text-[11px] text-[var(--ink-faint)]">
          Text-based PDFs only. Scanned images need OCR first.
        </p>
      </div>
    </div>
  );
}
