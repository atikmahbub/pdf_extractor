/**
 * Curated, licence-safe web fonts. The source PDF's embedded fonts cannot be
 * reused directly, so each is mapped to the closest available family -- serif
 * to serif, grotesque to grotesque, mono to mono. Matching the *category* is
 * what preserves the document's character; matching the exact face is neither
 * possible nor necessary.
 */
export interface FontOption {
  id: string;
  label: string;
  cssVar: string;
  fallback: string;
  category: "serif" | "sans" | "mono";
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: "serif",
    label: "Source Serif",
    cssVar: "--font-source-serif",
    fallback: "Georgia, 'Times New Roman', serif",
    category: "serif",
  },
  {
    id: "lora",
    label: "Lora",
    cssVar: "--font-lora",
    fallback: "Georgia, serif",
    category: "serif",
  },
  {
    id: "sans",
    label: "Inter",
    cssVar: "--font-inter",
    fallback: "system-ui, -apple-system, sans-serif",
    category: "sans",
  },
  {
    id: "plex-sans",
    label: "IBM Plex Sans",
    cssVar: "--font-plex-sans",
    fallback: "system-ui, sans-serif",
    category: "sans",
  },
  {
    id: "mono",
    label: "IBM Plex Mono",
    cssVar: "--font-plex-mono",
    fallback: "ui-monospace, SFMono-Regular, monospace",
    category: "mono",
  },
];

export const fontById = (id: string): FontOption =>
  FONT_OPTIONS.find((f) => f.id === id) ?? FONT_OPTIONS[0];

export const fontStack = (id: string): string => {
  const f = fontById(id);
  return `var(${f.cssVar}), ${f.fallback}`;
};

const MONO = /mono|courier|consol|menlo|typewriter/i;
const SERIF =
  /serif|times|georgia|garamond|book|minion|cambria|palatino|roman|caslon|baskerv/i;

/** Maps an embedded PDF font name onto the closest curated family. */
export function resolveFontFamily(family: string, fontName: string): string {
  const probe = `${family} ${fontName}`;
  if (MONO.test(probe)) return "mono";
  // "sans-serif" contains "serif", so sans must be excluded before testing it.
  if (/sans|helvetica|arial|grotes|inter|roboto|calibri/i.test(probe)) {
    return "sans";
  }
  if (SERIF.test(probe)) return "serif";
  // PDF fonts frequently arrive unnamed; serif is the safer default for the
  // document-style content this tool sees most.
  return "serif";
}
