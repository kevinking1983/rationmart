/** Minimal RFC 4180 CSV reader/writer: quoted fields, embedded commas/quotes/newlines, BOM, CRLF. */
// A cell this file wrote with csvSafe's apostrophe reads back as it was.
const unsafe = (s: string) => (/^'[=+\-@\t\r]/.test(s) && s.length > 2 ? s.slice(1) : s);
export const parseCsv = (text: string): string[][] => {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(unsafe(field));
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(unsafe(field));
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(unsafe(field));
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
};

// rv-notify review: names and areas typed by anyone (the waitlist without a login, customers' names)
// reach these files, and a spreadsheet runs a cell that starts with = + - @ (or a tab or a return) as a
// formula. Such a text cell gets a leading apostrophe, which spreadsheets show as plain text; plain
// numbers ("-120.50", "+5") are left as they are, and parseCsv takes the apostrophe off again.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;
export const csvSafe = (s: string) => (s.length > 1 && FORMULA_START.test(s) && !PLAIN_NUMBER.test(s) ? `'${s}` : s);

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : typeof v === "number" ? String(v) : csvSafe(String(v));
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: (string | number | null | undefined)[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export const downloadCsv = (filename: string, rows: (string | number | null | undefined)[][]) => {
  // BOM so Excel opens UTF-8 (₹, Hindi names) correctly.
  const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};
