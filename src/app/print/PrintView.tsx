"use client";

import { useEffect, useState } from "react";
import { DocCanvas } from "@/components/DocCanvas";
import type { DocLayout } from "@/layout/useLayout";
import type { PdfDoc } from "@/schema/document";

export interface PrintPayload {
  doc: PdfDoc;
  layout: DocLayout;
}

declare global {
  interface Window {
    __PRINT_PAYLOAD__?: PrintPayload;
    __PRINT_READY__?: boolean;
  }
}

/**
 * The export renderer.
 *
 * Note what it does *not* do: it never measures and never paginates. The layout
 * computed in the user's browser arrives as data and is rendered verbatim. That
 * is the whole WYSIWYG guarantee -- even if headless Chrome's font metrics
 * drifted a fraction from the user's browser, page breaks could not move,
 * because nothing here is in a position to move them.
 */
export function PrintView() {
  const [payload, setPayload] = useState<PrintPayload | null>(null);

  useEffect(() => {
    const p = window.__PRINT_PAYLOAD__;
    if (!p) return;
    setPayload(p);
    document.fonts.ready.then(() => {
      requestAnimationFrame(() => {
        window.__PRINT_READY__ = true;
      });
    });
  }, []);

  if (!payload) return null;

  return (
    <DocCanvas
      layout={payload.layout}
      theme={payload.doc.theme}
      targetPages={payload.doc.targetPages}
      print
    />
  );
}
