"use client";

import { useEffect, useState } from "react";
import type { TextRun } from "@/schema/document";
import { rangeHasStyle, type RunPatch } from "@/editor/runs";
import type { SelectionInfo } from "./EditableBlock";

/**
 * Formatting for the selected text, anchored to the selection itself.
 *
 * It has to sit next to the words rather than in the side panel, because
 * clicking anything outside the page clears the selection before the click
 * lands. `onMouseDown` is prevented here for the same reason — that is what
 * keeps the highlight alive long enough for the button to act on it.
 *
 * Positioned `fixed` from the range's own viewport rect, so the canvas's zoom
 * transform cannot skew where it appears.
 */

interface Props {
  selection: SelectionInfo;
  runs: TextRun[];
  onFormat: (patch: RunPatch) => void;
}

export function SelectionToolbar({ selection, runs, onFormat }: Props) {
  const { rect, start, end } = selection;

  const isBold = rangeHasStyle(runs, start, end, (r) => r.bold);
  const isItalic = rangeHasStyle(runs, start, end, (r) => r.italic);
  const selectedColor = colorForRange(runs, start, end) ?? "#111827";
  const selectedHref = hrefForRange(runs, start, end);
  const [href, setHref] = useState(selectedHref ?? "");
  useEffect(() => setHref(selectedHref ?? ""), [selectedHref, start, end]);
  const commitHref = () => {
    const value = normaliseHref(href);
    setHref(value ?? "");
    onFormat({ href: value });
  };

  const top = Math.max(8, rect.top - 44);
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - 230, window.innerWidth - 470));

  return (
    <div
      // Preventing mousedown keeps focus and the selection in the page.
      onMouseDown={(e) => {
        // Buttons must retain the page selection. The URL input, however,
        // needs normal focus so the user can type; the character offsets are
        // already stored in SelectionInfo and remain safe while it is focused.
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
      style={{ position: "fixed", top, left, zIndex: 60 }}
      className="flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 px-1 py-1 shadow-xl"
    >
      <Button
        active={isBold}
        title="Bold the selected text"
        onClick={() => onFormat({ bold: !isBold })}
      >
        <span style={{ fontWeight: 700 }}>B</span>
      </Button>

      <span className="mx-1 h-4 w-px bg-slate-700" />
      <svg viewBox="0 0 24 24" className="ml-1 h-3.5 w-3.5 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1" /></svg>
      <input
        value={href}
        onChange={(e) => setHref(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitHref();
          }
        }}
        onBlur={commitHref}
        placeholder="Paste or edit URL"
        aria-label="Link URL"
        className="h-7 w-48 rounded border border-slate-700 bg-slate-800 px-2 text-[11px] text-white outline-none placeholder:text-slate-500 focus:border-indigo-400"
      />
      {selectedHref && <Button title="Remove link" onClick={() => { setHref(""); onFormat({ href: undefined }); }}>×</Button>}
      <Button
        active={isItalic}
        title="Italicise the selected text"
        onClick={() => onFormat({ italic: !isItalic })}
      >
        <span style={{ fontStyle: "italic", fontFamily: "Georgia, serif" }}>I</span>
      </Button>

      <label
        className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-200 transition hover:bg-slate-700"
        title="Change selected text colour"
      >
        <span className="text-[13px] font-semibold">A</span>
        <span
          className="absolute bottom-1 left-1.5 right-1.5 h-0.5 rounded-full"
          style={{ backgroundColor: selectedColor }}
        />
        <input
          type="color"
          value={selectedColor}
          onChange={(event) => onFormat({ color: event.target.value })}
          aria-label="Selected text colour"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>

      <span className="mx-1 h-4 w-px bg-slate-700" />

      <Button
        title="Make the selected text larger"
        onClick={() => onFormat({ sizeRatio: 1.15 })}
      >
        A<span className="text-[9px]">+</span>
      </Button>
      <Button
        title="Make the selected text smaller"
        onClick={() => onFormat({ sizeRatio: 0.88 })}
      >
        A<span className="text-[9px]">−</span>
      </Button>

      <span className="mx-1 h-4 w-px bg-slate-700" />

      <Button
        title="Clear formatting on the selected text"
        onClick={() =>
          onFormat({ bold: false, italic: false, sizeRatio: 1, color: undefined })
        }
      >
        <span className="text-[11px]">Clear</span>
      </Button>
    </div>
  );
}

function normaliseHref(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const withProtocol = /^[a-z][a-z\d+.-]*:/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const url = new URL(withProtocol);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol)
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function hrefForRange(runs: TextRun[], start: number, end: number): string | undefined {
  let offset = 0;
  for (const run of runs) {
    const runEnd = offset + run.text.length;
    if (runEnd > start && offset < end && run.href) return run.href;
    offset = runEnd;
  }
  return undefined;
}

function colorForRange(
  runs: TextRun[],
  start: number,
  end: number,
): string | undefined {
  let offset = 0;
  for (const run of runs) {
    const runEnd = offset + run.text.length;
    if (runEnd > start && offset < end && run.color) return run.color;
    offset = runEnd;
  }
  return undefined;
}

function Button({
  children,
  onClick,
  title,
  active = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-[13px] transition ${
        active
          ? "bg-white text-slate-900"
          : "text-slate-200 hover:bg-slate-700"
      }`}
    >
      {children}
    </button>
  );
}
