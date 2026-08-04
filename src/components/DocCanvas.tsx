"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { DocLayout } from "@/layout/useLayout";
import type { Theme } from "@/schema/document";
import type { RunPatch } from "@/editor/runs";
import { BlockView } from "@/render/BlockView";
import { EditableBlock, type SelectionInfo } from "./EditableBlock";
import { SelectionToolbar } from "./SelectionToolbar";

/**
 * Renders a pre-computed layout. It performs no layout decisions of its own --
 * given the same DocLayout on screen and in headless Chrome you get the same
 * pages, which is the entire WYSIWYG guarantee.
 *
 * Editing happens directly on the page rather than in a side panel, so what you
 * type is immediately in the place it will print.
 */

interface Props {
  layout: DocLayout;
  theme: Theme;
  targetPages: number;
  scale?: number;
  print?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onEditText?: (blockId: string, text: string) => void;
  /** Applies inline formatting to a character range within one block. */
  onFormatRange?: (
    blockId: string,
    start: number,
    end: number,
    patch: RunPatch,
  ) => void;
}

export function DocCanvas({
  layout,
  theme,
  targetPages,
  scale = 1,
  print = false,
  selectedId,
  onSelect,
  onEditText,
  onFormatRange,
}: Props) {
  const { pageBox, pagination, atoms } = layout;
  const byId = new Map(atoms.map((a) => [a.id, a]));
  const [textSelection, setTextSelection] = useState<SelectionInfo | null>(null);

  const selectedBlock = textSelection
    ? byId.get(textSelection.blockId)?.block
    : undefined;

  return (
    <div
      style={{
        transform: print ? undefined : `scale(${scale})`,
        transformOrigin: "top center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: print ? 0 : 28,
      }}
    >
      {typeof document !== "undefined" && textSelection && selectedBlock && onFormatRange && createPortal(
        <SelectionToolbar
          selection={textSelection}
          runs={selectedBlock.runs}
          onFormat={(patch) =>
            onFormatRange(
              textSelection.blockId,
              textSelection.start,
              textSelection.end,
              patch,
            )
          }
        />,
        document.body,
      )}

      {pagination.pages.map((page) => {
        const beyond = page.index >= targetPages;
        const sheet = (
          <div
            key="sheet"
            data-page={page.index}
            className={print ? undefined : "doc-page"}
            style={{
              width: pageBox.pageWidth,
              height: pageBox.pageHeight,
              paddingTop: pageBox.marginTop,
              paddingBottom: pageBox.marginBottom,
              paddingLeft: pageBox.marginLeft,
              paddingRight: pageBox.marginRight,
              boxSizing: "border-box",
              background: "#fff",
              position: "relative",
              overflow: "hidden",
              ...(print
                ? {}
                : {
                    borderRadius: 2,
                    boxShadow: beyond
                      ? "0 0 0 1.5px #e11d48, 0 12px 32px -8px rgba(15,23,42,.25)"
                      : "0 12px 32px -8px rgba(15,23,42,.18)",
                  }),
            }}
          >
            <div style={{ height: "100%" }}>
              {page.placements.map((placement, i) => {
                const atom = byId.get(placement.atomId);
                if (!atom) return null;

                const editable =
                  !print && !placement.lineRange && atom.kind !== "spacer";

                return (
                  <div
                    key={`${placement.atomId}:${i}`}
                    data-atom={placement.atomId}
                    onClick={
                      print ? undefined : () => onSelect?.(placement.atomId)
                    }
                    style={{
                      // Gaps are explicit spacer heights, exactly what the
                      // paginator budgeted. No CSS margins anywhere, so nothing
                      // can collapse and desync from the measurement.
                      marginTop: placement.gapBefore,
                      position: "relative",
                      outline:
                        !print && selectedId === placement.atomId
                          ? "1.5px solid #6366f1"
                          : placement.oversized && !print
                            ? "1.5px dashed #e11d48"
                            : undefined,
                      outlineOffset: 2,
                      borderRadius: 2,
                    }}
                  >
                    {editable && onEditText ? (
                      <EditableBlock
                        block={atom.block}
                        theme={theme}
                        isList={atom.kind === "list-item"}
                        onCommitText={(text) =>
                          onEditText(placement.atomId, text)
                        }
                        onSelect={setTextSelection}
                      />
                    ) : (
                      <BlockView
                        block={atom.block}
                        theme={theme}
                        lineRange={placement.lineRange}
                        lineHeightPx={
                          placement.lineRange
                            ? placement.height /
                              (placement.lineRange[1] - placement.lineRange[0])
                            : undefined
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );

        if (print) return sheet;

        // The page label lives *outside* the sheet. Anything inside it is
        // document content and would end up in the exported PDF -- and in any
        // text extracted from the preview for comparison.
        return (
          <div
            key={page.index}
            style={{ display: "flex", flexDirection: "column", gap: 6 }}
          >
            {sheet}
            <span
              style={{
                alignSelf: "flex-end",
                fontSize: 10,
                letterSpacing: ".06em",
                color: beyond ? "#e11d48" : "#94a3b8",
                fontFamily: "var(--font-inter), system-ui",
                userSelect: "none",
              }}
            >
              {beyond
                ? `PAGE ${page.index + 1} · OVER TARGET`
                : `PAGE ${page.index + 1} OF ${targetPages}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
