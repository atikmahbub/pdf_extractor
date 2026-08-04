"use client";

import { useCallback, useEffect, useRef } from "react";
import type { Block, Theme } from "@/schema/document";
import { runsSignature, runsText } from "@/editor/runs";
import {
  headerDividerDecoration,
  resolvedStyle,
  sectionHeadingDecoration,
} from "@/render/BlockView";
import { mmToPx } from "@/layout/geometry";

/**
 * A single-block contenteditable that renders runs, not plain text.
 *
 * Scoping contenteditable to one block avoids the classic cursor-jump bug:
 * React never re-renders the node the caret sits in, because the DOM is only
 * rewritten when the run list actually changes identity. Rendering the runs as
 * spans — rather than flattening them to text — is what lets a single bold word
 * inside a line stay visibly bold while it is being edited.
 */

export interface SelectionInfo {
  blockId: string;
  start: number;
  end: number;
  rect: DOMRect;
}

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const escapeAttr = (s: string) =>
  escapeHtml(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function runsToHtml(block: Block, theme: Theme): string {
  return block.runs
    .map((run) => {
      const style: string[] = [];
      if (run.bold) style.push("font-weight:700");
      if (run.italic) style.push("font-style:italic");
      if (run.sizeRatio !== 1) style.push(`font-size:${run.sizeRatio}em`);
      const colour = theme.textColorOverride ?? run.color;
      if (colour && colour !== block.style.color) style.push(`color:${colour}`);
      if (run.href) {
        style.push("text-decoration:underline", "text-underline-offset:.14em");
      }
      // A zero-width joiner would break offset maths, so empty runs are skipped
      // rather than rendered as an empty span.
      return run.text
        ? `<span${run.href ? ` data-href="${escapeAttr(run.href)}"` : ""} style="${style.join(";")}">${escapeHtml(run.text)}</span>`
        : "";
    })
    .join("");
}

/** Character offsets of a range within an element's text content. */
function offsetsWithin(
  root: HTMLElement,
  range: Range,
): { start: number; end: number } {
  const pre = document.createRange();
  pre.selectNodeContents(root);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  return { start, end: start + range.toString().length };
}

/** Places the caret/selection back at character offsets after a DOM rewrite. */
function restoreSelection(root: HTMLElement, start: number, end: number): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let startNode: Node | null = null;
  let startOffset = 0;
  let endNode: Node | null = null;
  let endOffset = 0;

  let node = walker.nextNode();
  while (node) {
    const len = node.textContent?.length ?? 0;
    if (!startNode && seen + len >= start) {
      startNode = node;
      startOffset = start - seen;
    }
    if (!endNode && seen + len >= end) {
      endNode = node;
      endOffset = end - seen;
      break;
    }
    seen += len;
    node = walker.nextNode();
  }
  if (!startNode || !endNode) return;

  const range = document.createRange();
  range.setStart(startNode, Math.max(0, startOffset));
  range.setEnd(endNode, Math.max(0, endOffset));
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** Insert a newline as text, avoiding browser-specific <div>/<br> markup. */
function insertSoftBreak(root: HTMLElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  range.deleteContents();
  const newline = document.createTextNode("\n");
  range.insertNode(newline);
  range.setStartAfter(newline);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

interface Props {
  block: Block;
  theme: Theme;
  isList: boolean;
  onCommitText: (text: string) => void;
  onSelect: (info: SelectionInfo | null) => void;
}

export function EditableBlock({
  block,
  theme,
  isList,
  onCommitText,
  onSelect,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const signature = runsSignature(block.runs);
  const lastSignature = useRef<string>("");
  const pendingSelection = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (lastSignature.current === signature) return;

    const hadFocus = document.activeElement === el;
    el.innerHTML = runsToHtml(block, theme);
    lastSignature.current = signature;

    // A rewrite destroys the selection, so formatting would otherwise clear the
    // highlight the user is still working with.
    const pending = pendingSelection.current;
    if (hadFocus && pending) {
      restoreSelection(el, pending.start, pending.end);
    }
  }, [signature, block, theme]);

  const report = useCallback(() => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      pendingSelection.current = null;
      onSelect(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;

    const { start, end } = offsetsWithin(el, range);
    if (end <= start) {
      pendingSelection.current = null;
      onSelect(null);
      return;
    }
    pendingSelection.current = { start, end };
    onSelect({ blockId: block.id, start, end, rect: range.getBoundingClientRect() });
  }, [block.id, onSelect]);

  const base = resolvedStyle(block, theme);

  const editable = (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onMouseUp={report}
      onKeyUp={report}
      onBlur={(e) => {
        const text = e.currentTarget.textContent ?? "";
        if (text !== runsText(block.runs)) onCommitText(text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.blur();
        // Shift+Enter inserts a model-safe soft break. Plain Enter commits.
        if (e.key === "Enter") {
          e.preventDefault();
          if (e.shiftKey) {
            if (insertSoftBreak(e.currentTarget)) queueMicrotask(report);
          } else {
            e.currentTarget.blur();
          }
        }
      }}
      style={{
        outline: "none",
        flex: isList ? 1 : undefined,
        textAlign: base.textAlign,
        cursor: "text",
        whiteSpace: "pre-wrap",
      }}
    />
  );

  const indent = mmToPx(block.style.indentMm);

  if (isList) {
    return (
      <div style={{ ...base, paddingLeft: indent, display: "flex", gap: 6 }}>
        <span style={{ flexShrink: 0 }}>•</span>
        {editable}
      </div>
    );
  }
  return (
    <div
      style={{
        ...base,
        paddingLeft: indent,
        ...headerDividerDecoration(block, base.color),
        ...sectionHeadingDecoration(block, base.color),
      }}
    >
      {editable}
    </div>
  );
}
