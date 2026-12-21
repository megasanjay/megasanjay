import { readFileSync } from "node:fs";
import * as fontkit from "fontkit";
import type { Font } from "fontkit";
import subsetFont from "subset-font";

export type Face = "display" | "body" | "mono";

// The same type as sanjaysoundarajan.dev.
const FILES: Record<Face, URL> = {
  display: fontFile("bricolage-grotesque", 600),
  body: fontFile("atkinson-hyperlegible-next", 400),
  mono: fontFile("atkinson-hyperlegible-mono", 400),
};

export const FAMILY: Record<Face, string> = {
  display: `"Card Display", ui-sans-serif, system-ui, sans-serif`,
  body: `"Card Body", ui-sans-serif, system-ui, sans-serif`,
  mono: `"Card Mono", ui-monospace, SFMono-Regular, Menlo, monospace`,
};

function fontFile(pkg: string, weight: number): URL {
  return new URL(`../node_modules/@fontsource/${pkg}/files/${pkg}-latin-${weight}-normal.woff2`, import.meta.url);
}

/**
 * Measures text with the same fonts that end up embedded in the SVG, and remembers
 * every character drawn so each font can be cut down to just those glyphs.
 */
export class Fonts {
  private faces = new Map<Face, { buffer: Buffer; font: Font }>();
  private used: Record<Face, Set<string>> = { display: new Set(), body: new Set(), mono: new Set() };

  constructor() {
    for (const face of Object.keys(FILES) as Face[]) {
      const buffer = readFileSync(FILES[face]);
      this.faces.set(face, { buffer, font: fontkit.create(buffer) as Font });
    }
  }

  use(face: Face, text: string): void {
    for (const ch of text) this.used[face].add(ch);
  }

  width(face: Face, text: string, size: number): number {
    const { font } = this.faces.get(face)!;
    return (font.layout(text).advanceWidth / font.unitsPerEm) * size;
  }

  /** Shorten text with an ellipsis until it fits in maxWidth. */
  fit(face: Face, text: string, size: number, maxWidth: number): string {
    if (this.width(face, text, size) <= maxWidth) return text;
    let s = text;
    while (s.length > 1 && this.width(face, `${s}\u2026`, size) > maxWidth) s = s.slice(0, -1);
    return `${s.trimEnd()}\u2026`;
  }

  /** Break text into lines no wider than maxWidth. */
  wrap(face: Face, text: string, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.width(face, next, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  /** @font-face rules with each font subset to the characters actually drawn. */
  async fontFaces(): Promise<string> {
    const rules: string[] = [];
    for (const [face, { buffer }] of this.faces) {
      const chars = [...this.used[face]].join("");
      if (!chars) continue;
      const subset = await subsetFont(buffer, chars, { targetFormat: "woff2" });
      const name = FAMILY[face].split(",")[0];
      rules.push(
        `@font-face { font-family: ${name}; src: url(data:font/woff2;base64,${subset.toString("base64")}) format("woff2"); }`,
      );
    }
    return rules.join("\n");
  }
}
