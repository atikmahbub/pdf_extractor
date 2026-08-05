"use client";

import type { Block, BlockStyle, Theme } from "@/schema/document";
import { blockText } from "@/schema/document";
import { resolvedAlign, resolvedWeight } from "@/render/BlockView";
import { FONT_OPTIONS } from "@/render/fonts";

/**
 * Controls for one selected block.
 *
 * Alignment and weight belong here rather than in the global panel because
 * they are per-block properties measured from the source: a document has a
 * centred title, justified body and left-aligned captions, and flattening them
 * to one value would destroy exactly the layout this tool exists to preserve.
 * The global panel offers overrides for when that *is* what you want.
 */

const ALIGNMENTS = [
  { value: "left", label: "Left", icon: [16, 11, 16, 11] },
  { value: "center", label: "Centre", icon: [16, 11, 16, 11] },
  { value: "right", label: "Right", icon: [16, 11, 16, 11] },
  { value: "justify", label: "Justify", icon: [16, 16, 16, 16] },
] as const;

const WEIGHTS = [
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
];

interface Props {
  block: Block;
  theme: Theme;
  onStyle: (patch: Partial<BlockStyle>) => void;
  onToggleHidden: () => void;
  onInsertAbove: () => void;
  onInsertBelow: () => void;
  onClear: () => void;
}

export function BlockControls({
  block,
  theme,
  onStyle,
  onToggleHidden,
  onInsertAbove,
  onInsertBelow,
  onClear,
}: Props) {
  const s = block.style;
  const effectiveWeight = resolvedWeight(block, theme);
  const effectiveAlign = resolvedAlign(block, theme);
  const alignLocked = theme.alignOverride !== null;
  const weightShifted = theme.weightDelta !== 0;

  return (
    <div className="m-4 mb-2 rounded-2xl border border-indigo-100 bg-[linear-gradient(160deg,#ffffff,#f8f7ff)] p-4 shadow-[0_12px_30px_-24px_rgba(79,70,229,.45)]">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <span className="rounded-full bg-indigo-50 px-2 py-1 text-[9px] font-bold uppercase tracking-[.1em] text-indigo-600 ring-1 ring-indigo-100">Selected</span>
          <h3 className="mt-2 text-[12px] font-semibold capitalize text-slate-700">{block.type.replace("-", " ")} block</h3>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[var(--ink-faint)] shadow-sm ring-1 ring-slate-200 transition hover:text-[var(--ink)]"
          title="Deselect"
        >
          ×
        </button>
      </div>

      <p className="mb-4 line-clamp-2 rounded-xl bg-white/80 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--ink-soft)] ring-1 ring-slate-100">
        {blockText(block) || "(empty)"}
      </p>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onInsertAbove}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-100 bg-white px-2 py-2 text-[11px] font-semibold text-indigo-600 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50"
        >
          <InsertIcon direction="up" />
          Add above
        </button>
        <button
          type="button"
          onClick={onInsertBelow}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-100 bg-white px-2 py-2 text-[11px] font-semibold text-indigo-600 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50"
        >
          <InsertIcon direction="down" />
          Add below
        </button>
      </div>

      <Field label="Alignment">
        <div className="flex gap-1">
          {ALIGNMENTS.map((a) => (
            <button
              key={a.value}
              type="button"
              title={alignLocked ? "Overridden globally" : a.label}
              onClick={() => onStyle({ align: a.value, indentMm: 0 })}
              className={`flex h-7 flex-1 items-center justify-center rounded-md border transition ${
                effectiveAlign === a.value
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-faint)] hover:border-[var(--ink-faint)]"
              } ${alignLocked ? "opacity-50" : ""}`}
            >
              <AlignIcon variant={a.value} />
            </button>
          ))}
        </div>
        {alignLocked && (
          <p className="mt-1 text-[10.5px] text-amber-700">
            A global alignment override is active and wins over this.
          </p>
        )}
      </Field>

      <Field label="Weight">
        <div className="flex gap-1">
          {WEIGHTS.map((w) => (
            <button
              key={w.value}
              type="button"
              onClick={() => onStyle({ fontWeight: w.value })}
              title={w.label}
              className={`h-7 flex-1 rounded-md border text-[11px] transition ${
                effectiveWeight === w.value
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink-faint)]"
              }`}
              style={{ fontWeight: w.value }}
            >
              Aa
            </button>
          ))}
        </div>
        {weightShifted && (
          <p className="mt-1 text-[10.5px] text-[var(--ink-faint)]">
            Shown after the global {theme.weightDelta > 0 ? "+" : ""}
            {theme.weightDelta} weight shift.
          </p>
        )}
      </Field>

      <Field label="Style">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => onStyle({ italic: !s.italic })}
            className={`h-7 flex-1 rounded-md border text-[12px] italic transition ${
              s.italic
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink-faint)]"
            }`}
          >
            Italic
          </button>
          <input
            type="color"
            value={s.color}
            onChange={(e) => onStyle({ color: e.target.value })}
            title="Block colour"
            className="h-7 w-12 rounded-md"
          />
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Size">
          <Nudge
            value={s.fontSizePt}
            step={0.5}
            min={4}
            max={96}
            decimals={1}
            suffix="pt"
            onChange={(v) => onStyle({ fontSizePt: v })}
          />
        </Field>

        <Field label="Indent">
          <Nudge
            value={s.indentMm}
            step={2}
            min={0}
            max={60}
            suffix="mm"
            onChange={(v) => onStyle({ indentMm: v })}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Space above">
          <Nudge
            value={s.spaceBeforePt}
            suffix="pt"
            onChange={(v) => onStyle({ spaceBeforePt: v })}
          />
        </Field>

        <Field label="Space below">
          <Nudge
            value={s.spaceAfterPt}
            suffix="pt"
            onChange={(v) => onStyle({ spaceAfterPt: v })}
          />
        </Field>
      </div>

      <p className="-mt-1 mb-3 text-[10.5px] leading-snug text-[var(--ink-faint)]">
        Neighbouring blocks share one gap — the larger of the two settings wins,
        so it never doubles.
      </p>

      <Field label="Font">
        <select
          value={s.fontFamily}
          onChange={(e) => onStyle({ fontFamily: e.target.value })}
          className="w-full rounded-lg border border-[var(--line)] bg-white px-2 py-1.5 text-[12.5px]"
        >
          {FONT_OPTIONS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>

      <button
        type="button"
        onClick={onToggleHidden}
        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] font-semibold text-slate-600 shadow-sm transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
      >
        {block.hidden ? "Show block" : "Hide block"}
      </button>
    </div>
  );
}

function InsertIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 7v10M7 12h10" />
      <path d={direction === "up" ? "m8 5 4-3 4 3" : "m8 19 4 3 4-3"} />
    </svg>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3">
      <span className="mb-1.5 block text-[11px] text-[var(--ink-soft)]">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A clamped numeric stepper. */
function Nudge({
  value,
  onChange,
  step = 2,
  min = 0,
  max = 120,
  decimals = 0,
  suffix = "",
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  suffix?: string;
}) {
  const clamp = (v: number) =>
    // Rounded to the step so repeated nudging cannot drift onto a value the
    // control could never display cleanly.
    Math.min(max, Math.max(min, Math.round(v / step) * step));

  return (
    <div className="flex items-center gap-1">
      <Stepper onClick={() => onChange(clamp(value - step))}>−</Stepper>
      <span className="flex-1 text-center font-mono text-[11px] tabular-nums text-[var(--ink-soft)]">
        {value.toFixed(decimals)}
        {suffix}
      </span>
      <Stepper onClick={() => onChange(clamp(value + step))}>+</Stepper>
    </div>
  );
}

function Stepper({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-6 w-6 shrink-0 rounded border border-[var(--line)] text-[var(--ink-faint)] transition hover:border-[var(--ink-faint)] hover:text-[var(--ink)]"
    >
      {children}
    </button>
  );
}

/** Four short rules whose ragged edge shows the alignment at a glance. */
function AlignIcon({ variant }: { variant: string }) {
  const rows =
    variant === "left"
      ? [14, 9, 14, 8]
      : variant === "right"
        ? [14, 9, 14, 8]
        : variant === "center"
          ? [14, 9, 14, 8]
          : [14, 14, 14, 14];

  return (
    <svg viewBox="0 0 18 14" className="h-3.5 w-4.5" aria-hidden>
      {rows.map((w, i) => {
        const x =
          variant === "right"
            ? 16 - w
            : variant === "center"
              ? (16 - w) / 2 + 1
              : 2;
        return (
          <rect
            key={i}
            x={x}
            y={1 + i * 3.4}
            width={w}
            height={1.6}
            rx={0.8}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}
