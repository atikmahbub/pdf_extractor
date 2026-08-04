"use client";

import { useState } from "react";
import type { AutoFitCandidate, TrimSuggestion } from "@/layout/autofit";
import type { DocLayout } from "@/layout/useLayout";
import type { Theme } from "@/schema/document";

/**
 * Overflow is reported as a number, not a boolean: the exact deficit beyond the
 * target, phrased in lines. Fixes are *proposed* and applied only on click --
 * silently reflowing someone's document is the behaviour this design rejects.
 */

interface Props {
  layout: DocLayout;
  targetPages: number;
  candidates: AutoFitCandidate[];
  trims: TrimSuggestion[];
  computing: boolean;
  onRequestAutoFit: () => void;
  onApply: (theme: Theme) => void;
  onFocus: (atomId: string) => void;
}

export function FitBar({
  layout,
  targetPages,
  candidates,
  trims,
  computing,
  onRequestAutoFit,
  onApply,
  onFocus,
}: Props) {
  const [open, setOpen] = useState(false);
  const { pagination } = layout;
  const over = pagination.pageCount > targetPages;
  const fitting = candidates.filter((c) => c.fits);

  if (!over) {
    const last = pagination.pages[pagination.pages.length - 1];
    const fillPct = last
      ? Math.round((last.used / (last.used + last.free)) * 100)
      : 0;

    return (
      <div className="flex h-9 shrink-0 items-center gap-2.5 border-b border-[var(--line)] bg-emerald-50/60 px-4 text-[12.5px]">
        <Dot className="bg-emerald-500" />
        <span className="font-medium text-emerald-900">
          Fits {pagination.pageCount} of {targetPages} page
          {targetPages === 1 ? "" : "s"}
        </span>
        <span className="text-emerald-700/70">
          last page {fillPct}% full
        </span>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-rose-200 bg-rose-50/70">
      <div className="flex h-9 items-center gap-2.5 px-4 text-[12.5px]">
        <Dot className="bg-rose-500" />
        <span className="font-medium text-rose-900">
          {pagination.overflowLines} line
          {pagination.overflowLines === 1 ? "" : "s"} over {targetPages} page
          {targetPages === 1 ? "" : "s"}
        </span>
        <span className="text-rose-700/70">
          currently {pagination.pageCount} pages
        </span>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            if (!open) onRequestAutoFit();
          }}
          className="ml-auto rounded-md bg-rose-600 px-3 py-1 text-[12px] font-medium text-white transition hover:bg-rose-700"
        >
          {open ? "Close" : "Make it fit"}
        </button>
      </div>

      {open && (
        <div className="space-y-4 border-t border-rose-200 px-4 py-3.5">
          {computing && (
            <p className="text-[12.5px] text-rose-800">Trying fit options…</p>
          )}

          {!computing && fitting.length === 0 && candidates.length > 0 && (
            <p className="text-[12.5px] leading-relaxed text-rose-800">
              No single adjustment fits this in {targetPages} page
              {targetPages === 1 ? "" : "s"} without distorting the original
              too far. Shorten some text below, or raise the page target.
            </p>
          )}

          {fitting.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-rose-900/60">
                Adjustments that fit
              </h4>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {fitting.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onApply(c.theme)}
                    className="rounded-lg border border-rose-200 bg-white px-3 py-2.5 text-left transition hover:border-rose-400 hover:shadow-sm"
                  >
                    <div className="text-[13px] font-medium text-[var(--ink)]">
                      {c.label}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[var(--ink-faint)]">
                      {c.description}
                    </div>
                    <div className="mt-1.5 font-mono text-[10px] text-[var(--ink-faint)]">
                      {Math.round(c.theme.fontScale * 100)}% type ·{" "}
                      {Math.round(c.theme.spacingScale * 100)}% gaps
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {trims.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-rose-900/60">
                Or shorten the longest blocks near the break
              </h4>
              <ul className="space-y-1">
                {trims.map((t) => (
                  <li key={t.atomId}>
                    <button
                      type="button"
                      onClick={() => onFocus(t.atomId)}
                      title={t.text}
                      className="flex w-full items-center gap-2 rounded-md border border-[var(--line)] bg-white px-2.5 py-1.5 text-left text-[12px] transition hover:border-[var(--ink-faint)]"
                    >
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ink-faint)]">
                        p{t.pageIndex + 1}
                      </span>
                      <span className="truncate text-[var(--ink-soft)]">
                        {t.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Dot = ({ className }: { className: string }) => (
  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${className}`} />
);
