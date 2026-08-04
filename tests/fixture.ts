import type { Browser } from "puppeteer";
import { writeFile } from "node:fs/promises";

/**
 * Generates a realistic multi-page source PDF to import. Producing it from HTML
 * gives a genuine text-layer PDF with mixed sizes, weights, colours, alignment
 * and bullets -- the attributes extraction is supposed to preserve.
 */
export async function makeSourcePdf(
  browser: Browser,
  path: string,
): Promise<void> {
  const page = await browser.newPage();
  await page.setContent(HTML, { waitUntil: "load" });
  await page.evaluateHandle("document.fonts.ready");
  const bytes = await page.pdf({
    format: "a4",
    printBackground: true,
    margin: { top: "20mm", bottom: "20mm", left: "22mm", right: "22mm" },
  });
  await writeFile(path, bytes);
  await page.close();
}

/**
 * A dense document that fills two pages almost completely, in a sans face.
 *
 * Slack hides margin-estimation errors: a document with a half-empty last page
 * still lands on the right page count even if every page is a centimetre too
 * short. This one has nowhere to absorb an error, so it catches the case where
 * the reproduction spills onto an extra page.
 */
export async function makeDensePdf(
  browser: Browser,
  path: string,
): Promise<number> {
  const page = await browser.newPage();
  await page.setContent(DENSE_HTML, { waitUntil: "load" });
  await page.evaluateHandle("document.fonts.ready");
  const bytes = await page.pdf({
    format: "a4",
    printBackground: true,
    margin: { top: "18mm", bottom: "18mm", left: "20mm", right: "20mm" },
  });
  await writeFile(path, bytes);
  await page.close();

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  return doc.numPages;
}

const DENSE_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
 body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.4;color:#222;margin:0}
 h1{font-size:19pt;margin:0 0 6pt} h2{font-size:12pt;margin:14pt 0 5pt}
 p{margin:0 0 8pt;text-align:justify} li{margin-bottom:3pt}
</style></head><body>
 <h1>Operational Readiness Report</h1>
 ${Array.from({ length: 9 }, (_, i) => `
 <h2>Section ${i + 1}. Capacity and reliability</h2>
 <p>The platform team assessed throughput, latency and error budget consumption across
 the estate during the review period. Findings are grouped by service tier and weighted
 by customer impact rather than raw request volume, which historically over-represented
 internal traffic and understated the effect of regional degradation on end users.</p>
 <ul><li>Median recovery time fell substantially after the runbook programme.</li>
 <li>Alert volume per engineer dropped once unactioned alerts were removed.</li></ul>`).join("")}
</body></html>`;

const HTML = `
<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Georgia, serif; font-size: 11pt; line-height: 1.45; color: #1a1a1a; margin: 0; }
  h1 { font-size: 22pt; margin: 0 0 4pt; color: #14306b; }
  h2 { font-size: 13pt; margin: 18pt 0 6pt; color: #14306b; }
  p  { margin: 0 0 9pt; text-align: justify; }
  .sub { font-size: 10pt; color: #6b7280; margin: 0 0 16pt; }
  .center { text-align: center; }
  ul { margin: 0 0 10pt; padding-left: 16pt; }
  li { margin-bottom: 4pt; }
  .note { color: #a12b2b; font-style: italic; }
</style></head><body>
  <h1>Distributed Systems Review</h1>
  <p class="sub">Prepared by the Platform Group · Q3</p>

  <h2>Summary</h2>
  <p>This document reviews the reliability of the ingestion platform over the
  preceding quarter. It covers incident volume, mean time to recovery, and the
  structural changes proposed for the coming period. The review is intended for
  both engineering and operational readers, and avoids implementation detail
  except where it bears directly on reliability outcomes.</p>
  <p>Overall availability improved against the previous quarter, though the
  improvement is unevenly distributed across services. Two services account for
  the large majority of remaining error budget consumption, and both are
  scheduled for structural work.</p>

  <h2>Findings</h2>
  <ul>
    <li>Median time to recovery fell from 42 minutes to 15 minutes following the
    runbook standardisation programme.</li>
    <li>Alert volume per on-call engineer per week dropped from 11 to 3, largely
    by removing alerts that had never once been actioned.</li>
    <li>Two services consumed 78% of the quarter's total error budget.</li>
    <li>Deployment frequency rose 2.4x with no corresponding rise in change
    failure rate.</li>
  </ul>
  <p class="note">Note: figures for week 11 are partial due to a collection gap.</p>

  <h2>Capacity</h2>
  <p>Peak throughput reached 240k events per second during the September
  campaign, against a provisioned ceiling of 300k. Headroom was therefore
  adequate, but the margin is thinner than the target policy of 40% and should
  be revisited before the next campaign cycle begins in earnest.</p>
  <p>Storage growth continues to track slightly above forecast. The current
  trajectory reaches the existing allocation in approximately seven months,
  which leaves sufficient time for a planned expansion rather than an emergency
  one, provided the work is scheduled this quarter.</p>

  <h2>Recommendations</h2>
  <ul>
    <li>Fund the structural work on the two services consuming most of the error
    budget, ahead of new feature commitments.</li>
    <li>Raise provisioned capacity to restore the 40% headroom policy.</li>
    <li>Schedule the storage expansion within the current quarter.</li>
    <li>Continue the runbook programme into the remaining service teams.</li>
  </ul>

  <h2>Method</h2>
  <p>Incident data was drawn from the central incident register, filtered to
  severity one and two events. Availability figures are computed from synthetic
  probe results rather than from request logs, so they reflect user-visible
  availability rather than internal error rates. Where the two disagree
  materially, the discrepancy is noted in the appendix.</p>
  <p class="center">— End of review —</p>
</body></html>
`;
