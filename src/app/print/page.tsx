import { PrintView } from "./PrintView";

/**
 * Rendered only inside headless Chrome. The payload is injected on the document
 * before any script runs, so there is no fetch, no loading state and no chance
 * of capturing a half-populated frame.
 */
export default function PrintPage() {
  return (
    <>
      <style>{`
        html, body { margin: 0; padding: 0; background: #fff; }
        /* Each page container is already exactly one sheet, so force the PDF
           to break between them rather than letting Chrome flow them. */
        [data-page] { break-after: page; }
        [data-page]:last-child { break-after: auto; }
      `}</style>
      <PrintView />
    </>
  );
}
