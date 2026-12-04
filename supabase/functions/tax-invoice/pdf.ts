/**
 * A small PDF writer (PDF 1.4), enough for the GST tax invoice: A4 pages, text in the standard Helvetica and
 * Helvetica-Bold fonts (every PDF viewer has them, so nothing is embedded), lines and filled boxes. Written by
 * hand because the repository makes no other PDFs and no new packages are added (b2bbill build, 0155).
 *
 * The standard fonts have no rupee sign: amounts are written "Rs." (toPdfText). Text is plain ASCII: other
 * characters are spelt out or dropped. Coordinates are in points from the page's top-left corner.
 */

export const A4 = { width: 595.28, height: 841.89 };

export type Font = "regular" | "bold";

// Character widths (1/1000 of the font size) of Helvetica and Helvetica-Bold for ASCII 32 to 126 (their AFM files).
const W_REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584,
  584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667,
  611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500,
  722, 500, 500, 500, 334, 260, 334, 584,
];
const W_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584,
  584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667,
  611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556,
  778, 556, 556, 500, 389, 280, 389, 584,
];

const SPELT: Record<string, string> = {
  "₹": "Rs.", "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "−": "-", "·": "-", "•": "-", "…": "...", "×": "x",
  "≤": "<=", "≥": ">=", "→": "->", "\u00a0": " ", "\u202f": " ",
};

/** The text as the standard fonts can show it: plain ASCII (accents dropped, a few signs spelt out). */
export const toPdfText = (s: string): string =>
  [...String(s ?? "").normalize("NFKD")]
    .map((c) => SPELT[c] ?? c)
    .join("")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "");

/** The width of a text in points. */
export const textWidth = (s: string, font: Font, size: number): number => {
  const w = font === "bold" ? W_BOLD : W_REGULAR;
  let sum = 0;
  for (const c of toPdfText(s)) sum += w[c.charCodeAt(0) - 32] ?? 556;
  return (sum * size) / 1000;
};

/** The text cut into lines no wider than maxWidth (long words are cut too). */
export const wrapText = (s: string, font: Font, size: number, maxWidth: number): string[] => {
  const out: string[] = [];
  for (const para of toPdfText(s).split(/\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, font, size) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      let w = word;
      while (textWidth(w, font, size) > maxWidth && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && textWidth(w.slice(0, cut), font, size) > maxWidth) cut--;
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
};

const esc = (s: string) => toPdfText(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const n = (v: number) => (Math.round(v * 100) / 100).toString();

export interface TextOptions {
  font?: Font;
  size?: number;
  /** x is the left edge (left), the right edge (right) or the middle (center). */
  align?: "left" | "right" | "center";
  /** 0 black to 1 white. */
  gray?: number;
}

export class PdfPage {
  readonly ops: string[] = [];
  constructor(readonly width: number, readonly height: number) {}

  /** Text with its baseline at y (from the top). */
  text(x: number, y: number, s: string, o: TextOptions = {}): void {
    const font = o.font ?? "regular";
    const size = o.size ?? 9;
    const w = textWidth(s, font, size);
    const left = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    this.ops.push(`BT /${font === "bold" ? "F2" : "F1"} ${n(size)} Tf ${n(o.gray ?? 0)} g ${n(left)} ${n(this.height - y)} Td (${esc(s)}) Tj ET`);
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, gray = 0): void {
    this.ops.push(`${n(width)} w ${n(gray)} G ${n(x1)} ${n(this.height - y1)} m ${n(x2)} ${n(this.height - y2)} l S`);
  }

  /** A box filled grey (its top-left corner at x, y). */
  box(x: number, y: number, w: number, h: number, gray = 0.93): void {
    this.ops.push(`${n(gray)} g ${n(x)} ${n(this.height - y - h)} ${n(w)} ${n(h)} re f 0 g`);
  }
}

export class PdfDoc {
  readonly pages: PdfPage[] = [];
  constructor(readonly title = "", readonly author = "") {}

  addPage(): PdfPage {
    const p = new PdfPage(A4.width, A4.height);
    this.pages.push(p);
    return p;
  }

  /** The file. */
  bytes(): Uint8Array {
    const objects: string[] = [];
    const add = (body: string) => objects.push(body);
    // 1 catalog, 2 pages, 3 and 4 the fonts, 5 the information; then a page and its content for each page.
    const kids = this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
    add("<< /Type /Catalog /Pages 2 0 R >>");
    add(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>`);
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    add(`<< /Title (${esc(this.title)}) /Author (${esc(this.author)}) /Producer (RationMart) >>`);
    this.pages.forEach((p, i) => {
      const stream = p.ops.join("\n");
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.width)} ${n(p.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    });
    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    // Everything is ASCII, so a character is a byte and the offsets above are byte offsets.
    return new TextEncoder().encode(out);
  }
}
