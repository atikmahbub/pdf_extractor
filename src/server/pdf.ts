import puppeteer, { type Browser } from "puppeteer";
import type { DocLayout } from "@/layout/useLayout";
import type { PdfDoc } from "@/schema/document";

/**
 * Renders the exact same React components the user is looking at, inside
 * headless Chrome, and prints them. Not a canvas rasterisation -- real text,
 * real vector glyphs, embedded fonts, selectable and searchable output.
 */

let browserPromise: Promise<Browser> | null = null;

/** One browser per process; launching costs ~300ms of pure overhead per export. */
function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      args: ["--no-sandbox", "--font-render-hinting=none"],
    });
  }
  return browserPromise;
}

export async function renderPdf(
  doc: PdfDoc,
  layout: DocLayout,
  origin: string,
): Promise<Uint8Array> {
  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    // Injected before any script runs, so the print view finds its payload
    // synchronously on mount and never renders an empty frame.
    await page.evaluateOnNewDocument(
      (payload) => {
        window.__PRINT_PAYLOAD__ = payload;
      },
      { doc, layout } as never,
    );

    await page.goto(`${origin}/print`, { waitUntil: "networkidle0" });

    // Wait on the view's own readiness signal rather than a fixed timeout: it
    // fires after `document.fonts.ready` plus a paint, which is exactly when
    // the layout is final.
    await page.waitForFunction(() => window.__PRINT_READY__ === true, {
      timeout: 20_000,
    });

    return await page.pdf({
      // Physical units taken straight from the layout the screen used. No DPI
      // conversion anywhere in the pipeline, so nothing can round differently.
      width: `${layout.pageBox.widthMm}mm`,
      height: `${layout.pageBox.heightMm}mm`,
      printBackground: true,
      // Margins live inside the page component, where the paginator accounted
      // for them. A PDF-level margin would double-apply them.
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      pageRanges: `1-${layout.pagination.pageCount}`,
    });
  } finally {
    await page.close();
  }
}
