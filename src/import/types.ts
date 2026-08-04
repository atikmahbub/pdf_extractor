/** A text run as extracted from the PDF, with its visual metadata. */
export interface RawItem {
  str: string;
  x: number;
  /** Distance from the top of the page, already flipped from PDF's bottom-up origin. */
  y: number;
  width: number;
  height: number;
  fontName: string;
  fontFamily: string;
  fontSize: number;
  /** Synthetic italic detected from the text matrix. */
  skewed: boolean;
  color: string;
  href?: string;
  page: number;
  pageWidth: number;
  pageHeight: number;
}

export interface SourcePage {
  index: number;
  width: number;
  height: number;
}

/** Items merged into one visual line. */
export interface SourceLine {
  items: RawItem[];
  text: string;
  page: number;
  /** Left edge, in source px. */
  x: number;
  /** Right edge of the last item. */
  right: number;
  y: number;
  /** Dominant font size on the line. */
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color: string;
  fontFamily: string;
}
