"use client";

import type { PdfDoc, Theme } from "@/schema/document";
import { FONT_OPTIONS } from "@/render/fonts";

/**
 * Every control here adjusts the theme, which *scales* the source's own values
 * rather than replacing them. Raising the type scale keeps the document's
 * internal heading/body relationships intact instead of flattening everything
 * to one size — which is what makes customisation safe on an imported design.
 */

interface Props {
  doc: PdfDoc;
  onTheme: (patch: Partial<Theme>) => void;
  onReset: () => void;
  dirty: boolean;
}

export function Inspector({ doc, onTheme, onReset, dirty }: Props) {
  const t = doc.theme;

  return (
    <div className="space-y-4 px-4 pb-6">
      <div className="sticky top-0 z-[2] -mx-4 mb-1 flex items-center justify-between border-b border-slate-100 bg-white/90 px-5 py-4 backdrop-blur-xl">
        <div>
          <p className="text-[13px] font-semibold text-[var(--ink)]">Document style</p>
          <p className="mt-0.5 text-[10.5px] text-[var(--ink-faint)]">Global design controls</p>
        </div>
        {dirty && <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-bold uppercase tracking-[.08em] text-amber-700 ring-1 ring-amber-200">Modified</span>}
      </div>
      <Group title="Type">
        <Row label="Font">
          <select
            value={t.fontOverride ?? ""}
            onChange={(e) =>
              onTheme({ fontOverride: e.target.value || null })
            }
            className="w-[132px] rounded-lg border border-[var(--line)] bg-white px-2 py-1.5 text-[13px]"
          >
            <option value="">Keep original</option>
            {FONT_OPTIONS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </Row>

        <Slider
          label="Size"
          value={t.fontScale}
          min={0.7}
          max={1.4}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => onTheme({ fontScale: v })}
        />
        <Slider
          label="Line height"
          value={t.lineHeightScale}
          min={0.8}
          max={1.5}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => onTheme({ lineHeightScale: v })}
        />
        <Row label="Weight">
          <div className="flex gap-1">
            {[
              { d: -100, label: "Lighter" },
              { d: 0, label: "Original" },
              { d: 100, label: "Bolder" },
              { d: 200, label: "Boldest" },
            ].map((o) => (
              <button
                key={o.d}
                type="button"
                title={o.label}
                onClick={() => onTheme({ weightDelta: o.d })}
                className={`h-7 w-9 rounded-md border text-[11px] transition ${
                  t.weightDelta === o.d
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink-faint)]"
                }`}
                style={{ fontWeight: Math.min(700, 400 + Math.max(0, o.d)) }}
              >
                {o.d === 0 ? "0" : o.d > 0 ? `+${o.d / 100}` : o.d / 100}
              </button>
            ))}
          </div>
        </Row>

        <Slider
          label="Letter spacing"
          value={t.letterSpacingEm}
          min={-0.02}
          max={0.04}
          step={0.002}
          format={(v) => `${v.toFixed(3)}em`}
          onChange={(v) => onTheme({ letterSpacingEm: v })}
        />
      </Group>

      <Group title="Alignment">
        <div className="flex gap-1">
          {(
            [
              [null, "Original"],
              ["left", "Left"],
              ["center", "Centre"],
              ["right", "Right"],
              ["justify", "Justify"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              title={
                value === null
                  ? "Keep each block's own alignment"
                  : `Force ${label.toLowerCase()} on every block`
              }
              onClick={() => onTheme({ alignOverride: value })}
              className={`h-7 flex-1 rounded-md border text-[10.5px] transition ${
                t.alignOverride === value
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink-faint)]"
              }`}
            >
              {value === null ? "Orig" : label.slice(0, 4)}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-snug text-[var(--ink-faint)]">
          {t.alignOverride === null
            ? "Each block keeps the alignment it had in the source — centred titles stay centred, justified body stays justified."
            : "Every block is forced to this alignment, replacing the source's own."}
        </p>
      </Group>

      <Group title="Spacing">
        <Slider
          label="Between blocks"
          value={t.spacingScale}
          min={0}
          max={2}
          step={0.05}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => onTheme({ spacingScale: v })}
        />
        <Slider
          label="Margin top"
          value={t.marginTopMm}
          min={5}
          max={40}
          step={0.5}
          format={(v) => `${v.toFixed(1)}mm`}
          onChange={(v) => onTheme({ marginTopMm: v })}
        />
        <Slider
          label="Margin bottom"
          value={t.marginBottomMm}
          min={5}
          max={40}
          step={0.5}
          format={(v) => `${v.toFixed(1)}mm`}
          onChange={(v) => onTheme({ marginBottomMm: v })}
        />
        <Slider
          label="Margin left"
          value={t.marginLeftMm}
          min={5}
          max={40}
          step={0.5}
          format={(v) => `${v.toFixed(1)}mm`}
          onChange={(v) => onTheme({ marginLeftMm: v })}
        />
        <Slider
          label="Margin right"
          value={t.marginRightMm}
          min={5}
          max={40}
          step={0.5}
          format={(v) => `${v.toFixed(1)}mm`}
          onChange={(v) => onTheme({ marginRightMm: v })}
        />
      </Group>

      <Group title="Colour">
        <ColorRow
          label="Body text"
          value={t.textColorOverride}
          fallback="#111827"
          onChange={(v) => onTheme({ textColorOverride: v })}
        />
        <ColorRow
          label="Headings"
          value={t.headingColorOverride}
          fallback="#0f172a"
          onChange={(v) => onTheme({ headingColorOverride: v })}
        />
        <p className="pt-1 text-[11px] leading-snug text-[var(--ink-faint)]">
          Left unset, every block keeps the colour it had in the original PDF.
        </p>
      </Group>

      {dirty && (
        <button
          type="button"
          onClick={onReset}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[12px] font-semibold text-slate-600 shadow-sm transition hover:border-indigo-200 hover:text-indigo-700"
        >
          Reset to original
        </button>
      )}
    </div>
  );
}

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="control-card rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_-22px_rgba(15,23,42,.5)]">
      <h3 className="mb-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
        {title}
      </h3>
      <div className="space-y-3.5">{children}</div>
    </section>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] text-[var(--ink-soft)]">{label}</span>
      {children}
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-[13px] text-[var(--ink-soft)]">{label}</span>
        <span className="font-mono text-[11px] tabular-nums text-[var(--ink-faint)]">
          {format(value)}
        </span>
      </div>
      <input
        type="range"
        className="w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function ColorRow({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: string | null;
  fallback: string;
  onChange: (v: string | null) => void;
}) {
  return (
    <Row label={label}>
      <div className="flex items-center gap-2">
        {value === null ? (
          // Unset means "keep whatever each block had", which no single swatch
          // can honestly represent -- so it is labelled rather than coloured.
          <span className="text-[11px] text-[var(--ink-faint)]">Original</span>
        ) : (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-[11px] text-[var(--ink-faint)] underline underline-offset-2 hover:text-[var(--ink-soft)]"
          >
            reset
          </button>
        )}
        <input
          type="color"
          value={value ?? fallback}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 w-10 rounded-md"
          title={value === null ? "Set a colour for all blocks" : value}
        />
      </div>
    </Row>
  );
}
