"use client";

import { useCallback, useRef, useState } from "react";
import { PdfDoc } from "@/schema/document";

interface Props {
  onLoaded: (doc: PdfDoc, file: File) => void;
}

type State =
  | { status: "idle" }
  | { status: "reading"; name: string; progress: number; phase: string }
  | { status: "error"; message: string };

export function Uploader({ onLoaded }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(
    (file: File) => {
      if (
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
      ) {
        setState({ status: "error", message: "Choose a PDF file to continue." });
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        setState({ status: "error", message: "That PDF is larger than 20MB." });
        return;
      }

      setState({
        status: "reading",
        name: file.name,
        progress: 4,
        phase: "Preparing your PDF",
      });

      const form = new FormData();
      form.append("file", file);
      const request = new XMLHttpRequest();
      request.open("POST", "/api/import/pdf");

      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const uploaded = Math.round((event.loaded / event.total) * 38) + 7;
        setState({
          status: "reading",
          name: file.name,
          progress: Math.min(uploaded, 45),
          phase: "Uploading securely",
        });
      };

      request.upload.onload = () => {
        setState({
          status: "reading",
          name: file.name,
          progress: 56,
          phase: "Reading fonts and layout",
        });
      };

      const processingTimer = window.setInterval(() => {
        setState((current) =>
          current.status === "reading"
            ? {
                ...current,
                progress: Math.min(92, current.progress + 3),
                phase:
                  current.progress > 72
                    ? "Rebuilding editable pages"
                    : current.phase,
              }
            : current,
        );
      }, 420);

      request.onload = () => {
        window.clearInterval(processingTimer);
        let json: { doc?: unknown; error?: string } = {};
        try {
          json = JSON.parse(request.responseText);
        } catch {
          // The status-specific fallback below is more helpful than a parse error.
        }
        if (request.status < 200 || request.status >= 300) {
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

        setState({
          status: "reading",
          name: file.name,
          progress: 100,
          phase: "Ready to edit",
        });
        window.setTimeout(() => onLoaded(parsed.data, file), 180);
      };

      request.onerror = () => {
        window.clearInterval(processingTimer);
        setState({
          status: "error",
          message: "Could not reach the server. Check your connection.",
        });
      };

      request.send(form);
    },
    [onLoaded],
  );

  const busy = state.status === "reading";

  return (
    <div className="upload-shell flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
      <div className="rise grid w-full max-w-5xl overflow-hidden rounded-[30px] border border-white/70 bg-white/75 shadow-[0_32px_90px_-32px_rgba(30,41,59,.38)] backdrop-blur-xl lg:grid-cols-[.9fr_1.1fr]">
        <section className="relative overflow-hidden bg-[linear-gradient(145deg,#171541_0%,#342878_52%,#2563a7_100%)] p-8 text-white sm:p-11">
          <div className="upload-orb upload-orb-one" />
          <div className="upload-orb upload-orb-two" />
          <div className="relative flex h-full min-h-[360px] flex-col">
            <div className="mb-12 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                <DocumentIcon className="h-5 w-5" />
              </div>
              <span className="text-[15px] font-semibold tracking-wide">Reflow</span>
            </div>

            <div className="max-w-sm">
              <span className="inline-flex rounded-full border border-cyan-200/20 bg-cyan-200/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[.14em] text-cyan-100">
                PDF workspace
              </span>
              <h1 className="mt-5 text-[38px] font-semibold leading-[1.08] tracking-[-.035em] sm:text-[44px]">
                Make every page fit your next move.
              </h1>
              <p className="mt-5 text-[15px] leading-7 text-indigo-100/80">
                Turn a text-based PDF into a polished, editable document while
                preserving its visual character.
              </p>
            </div>

            <div className="mt-auto grid grid-cols-3 gap-2 pt-10">
              {["Edit in place", "Refit pages", "Export exactly"].map(
                (label, index) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/10 bg-white/[.07] px-3 py-3 backdrop-blur"
                  >
                    <span className="text-[10px] font-semibold text-cyan-200">
                      0{index + 1}
                    </span>
                    <p className="mt-1 text-[11px] leading-snug text-white/80">
                      {label}
                    </p>
                  </div>
                ),
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col justify-center p-7 sm:p-11">
          <div className="mb-7">
            <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] shadow-inner shadow-white">
              <DocumentIcon className="h-6 w-6" />
            </div>
            <h2 className="text-[26px] font-semibold tracking-[-.025em] text-[var(--ink)]">
              Open a PDF
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-soft)]">
              Drop your document below and we’ll prepare an editable workspace.
            </p>
          </div>

          <label
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (busy) return;
              const file = event.dataTransfer.files[0];
              if (file) upload(file);
            }}
            className={`upload-drop relative flex h-60 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[22px] border-2 border-dashed transition-all ${
              dragging
                ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_18px_45px_-24px_rgba(109,93,252,.6)]"
                : "border-slate-200 bg-slate-50/70 hover:border-indigo-300 hover:bg-indigo-50/40"
            } ${busy ? "pointer-events-none" : ""}`}
          >
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload(file);
                event.target.value = "";
              }}
            />

            {busy ? (
              <div className="w-full max-w-sm px-8 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[var(--accent)] shadow-[0_12px_30px_-15px_rgba(79,70,229,.55)]">
                  <DocumentIcon className="h-6 w-6 animate-pulse" />
                </div>
                <p className="mt-4 truncate text-[14px] font-semibold text-[var(--ink)]">
                  {state.name}
                </p>
                <p className="mt-1 text-[12px] text-[var(--ink-faint)]">
                  {state.phase}
                </p>
                <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="upload-progress h-full rounded-full"
                    style={{ width: `${state.progress}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[.1em] text-[var(--ink-faint)]">
                  <span>Importing</span>
                  <span>{state.progress}%</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 px-8 text-center">
                <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-indigo-500 shadow-[0_12px_28px_-16px_rgba(79,70,229,.6)] ring-1 ring-slate-200">
                  <UploadIcon />
                </div>
                <p className="text-[15px] font-semibold text-[var(--ink)]">
                  Drop a PDF here
                </p>
                <p className="text-[13px] text-[var(--ink-faint)]">
                  or{" "}
                  <span className="font-medium text-[var(--accent)]">
                    browse your files
                  </span>
                </p>
                <span className="mt-2 rounded-full bg-white px-3 py-1 text-[10px] font-medium text-slate-400 ring-1 ring-slate-200">
                  PDF · up to 20MB
                </span>
              </div>
            )}
          </label>

          {state.status === "error" && (
            <div className="rise mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[11px] font-bold text-rose-600">
                !
              </span>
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

          <p className="mt-5 text-center text-[11px] text-[var(--ink-faint)]">
            Text-based PDFs work best. Scanned pages need OCR first.
          </p>
        </section>
      </div>
    </div>
  );
}

function DocumentIcon({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 16V4m0 0L8 8m4-4 4 4" />
      <path d="M20 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2" />
    </svg>
  );
}
