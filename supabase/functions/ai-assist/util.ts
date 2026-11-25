/** Small helpers shared by the AI features and their tests. */

export type Json = Record<string, unknown>;

/**
 * RATION's own document numbers, as said or typed (any case, spaces or hyphens between the parts),
 * each with its canonical form. They are not personal data and features need them (track an order,
 * draft a reply to a ticket, read a slip for a purchase order), so redact keeps them. Order matters:
 * the first pattern that matches wins, and a number once found is not looked at again.
 * public.ai_redact (the database's copy, migration 0056) uses the same patterns in the same order.
 */
const pad = (n: string, width: number) => n.padStart(width, "0");
const SEP = "[ -]";
const NOT_AFTER = "(?<![A-Za-z0-9])";
export const DOCUMENT_NUMBERS: { kind: string; re: RegExp; canonical: (m: string[]) => string }[] = [
  // Influx IDs (migration 0052): IN-<location code>-<YYMM>-<number, 4 digits or more>.
  { kind: "influx", re: new RegExp(`${NOT_AFTER}IN-([A-Za-z0-9]{2,10})-([0-9]{4})-([0-9]{4,7})(?![0-9])`, "i"), canonical: (m) => `IN-${m[1].toUpperCase()}-${m[2]}-${m[3]}` },
  // ... said with spaces: "in rc 01 2611 12".
  {
    kind: "influx",
    re: new RegExp(`${NOT_AFTER}IN${SEP}+([A-Za-z]{1,8})${SEP}?([0-9]{1,3})${SEP}+([0-9]{2}(?:0[1-9]|1[0-2]))${SEP}+([0-9]{1,6})(?![0-9])`, "i"),
    canonical: (m) => `IN-${m[1].toUpperCase()}${m[2]}-${m[3]}-${m[4].length < 4 ? pad(m[4], 4) : m[4]}`,
  },
  // Tickets, invoices and credit notes (core.next_document_number): RTT26-0000012, RTI26-…, RTC26-….
  { kind: "ticket", re: new RegExp(`${NOT_AFTER}RT([TIC])${SEP}*([0-9]{2})${SEP}*([0-9]{1,7})(?![0-9])`, "i"), canonical: (m) => `RT${m[1].toUpperCase()}${m[2]}-${pad(m[3], 7)}` },
  // Orders since migration 0090 (a secret rule of the hidden count): RT26-482910365571, also said in fours.
  { kind: "order", re: new RegExp(`${NOT_AFTER}RT${SEP}*([0-9]{2})${SEP}*([0-9]{4})${SEP}?([0-9]{4})${SEP}?([0-9]{4})(?![0-9])`, "i"), canonical: (m) => `RT${m[1]}-${m[2]}${m[3]}${m[4]}` },
  // Orders per brand and financial year before 0090: RT26-0100001.
  { kind: "order", re: new RegExp(`${NOT_AFTER}RT${SEP}*([0-9]{2})${SEP}+([0-9]{6,7})(?![0-9])`, "i"), canonical: (m) => `RT${m[1]}-${pad(m[2], 7)}` },
  { kind: "order", re: new RegExp(`${NOT_AFTER}RT${SEP}*([0-9]{2})([0-9]{7})(?![0-9])`, "i"), canonical: (m) => `RT${m[1]}-${m[2]}` },
  // Orders numbered before migration 0012: RT100231.
  { kind: "order", re: new RegExp(`${NOT_AFTER}RT${SEP}*([0-9]{6,7})(?![0-9])`, "i"), canonical: (m) => `RT${m[1]}` },
  // Purchase orders (migration 0037): PO<YYMM>-<5 digits>.
  { kind: "po", re: new RegExp(`${NOT_AFTER}PO${SEP}*([0-9]{2}(?:0[1-9]|1[0-2]))${SEP}*([0-9]{1,5})(?![0-9])`, "i"), canonical: (m) => `PO${m[1]}-${pad(m[2], 5)}` },
];

/**
 * A location code said with a space or in small letters ("rc 01"), for a code RATION has ("RC01").
 * Only codes of letters and digits: a code that is a plain word or number is left alone.
 */
const locationPattern = (code: string): RegExp | null =>
  /^[A-Za-z0-9]{2,12}$/.test(code) && /[A-Za-z]/.test(code) && /[0-9]/.test(code)
    ? new RegExp(`${NOT_AFTER}${code.match(/[A-Za-z]+|[0-9]+/g)!.join(`${SEP}?`)}(?![A-Za-z0-9])`, "i")
    : null;

const PRIVATE_USE = /[-]/g;
const MAX_KEPT = 200;

/** The canonical form of one document number said on its own ("rtt 26 12" -> "RTT26-0000012"), or null. */
export const documentNumber = (text: string | null | undefined): string | null => {
  const t = String(text ?? "").trim();
  for (const d of DOCUMENT_NUMBERS) {
    const m = d.re.exec(t);
    if (m && m.index === 0 && m[0].length === t.length) return d.canonical(m);
  }
  return null;
};

/**
 * Personal data never goes to a model: e-mail addresses, phone numbers (any run of ten or more
 * digits, spaces and hyphens, with or without +91 or 0) and six-digit PIN codes are replaced.
 * RATION's own order, ticket, invoice, purchase order and Influx numbers are kept, written in their
 * canonical form ("rt 26 0100001" -> "RT26-0100001"), and so are the location codes given
 * (`locations`, "rc 01" -> "RC01"). Each number found is set aside before the personal-data rules
 * run and put back after, so those rules never cut one up.
 */
export const redact = (text: string, opts: { locations?: string[] } = {}): string => {
  const kept: string[] = [];
  const keep = (s: string, re: RegExp, canonical: (m: string[]) => string) => {
    for (let m = re.exec(s); m && kept.length < MAX_KEPT; m = re.exec(s)) {
      s = s.slice(0, m.index) + String.fromCharCode(0xe000 + kept.length) + s.slice(m.index + m[0].length);
      kept.push(canonical(m));
    }
    return s;
  };
  let s = text.replace(PRIVATE_USE, "").replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
  for (const d of DOCUMENT_NUMBERS) s = keep(s, d.re, d.canonical);
  for (const code of opts.locations ?? []) {
    const re = locationPattern(code);
    if (re) s = keep(s, re, () => code.toUpperCase());
  }
  s = s.replace(/\+?\d[\d\s-]{8,}\d/g, "[number]").replace(/\b\d{6}\b/g, "[pin]");
  return s.replace(PRIVATE_USE, (c) => kept[c.charCodeAt(0) - 0xe000] ?? "");
};

/** Telugu or Hindi script in the text (small local models write those poorly). */
export const hasIndicScript = (text: string): boolean => /[ऀ-ॿఀ-౿]/.test(text);

/**
 * Checks a model's answer against the JSON schemas used in prompts.ts (object, array, string,
 * number, integer, boolean, null, enum, anyOf). Returns the first problem, or null when it fits.
 */
export const schemaProblem = (schema: Json, value: unknown, path = "answer"): string | null => {
  if (Array.isArray(schema.anyOf)) {
    return (schema.anyOf as Json[]).some((s) => schemaProblem(s, value, path) === null) ? null : `${path} has the wrong type`;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return `${path} is not one of ${schema.enum.join(", ")}`;
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return `${path} is not an object`;
      const props = (schema.properties ?? {}) as Record<string, Json>;
      for (const key of (schema.required ?? []) as string[]) {
        if (!(key in (value as Json))) return `${path}.${key} is missing`;
      }
      for (const [key, sub] of Object.entries(props)) {
        if (key in (value as Json)) {
          const problem = schemaProblem(sub, (value as Json)[key], `${path}.${key}`);
          if (problem) return problem;
        }
      }
      return null;
    }
    case "array": {
      if (!Array.isArray(value)) return `${path} is not a list`;
      for (let i = 0; i < value.length; i++) {
        const problem = schemaProblem((schema.items ?? {}) as Json, value[i], `${path}[${i}]`);
        if (problem) return problem;
      }
      return null;
    }
    case "string":
      return typeof value === "string" ? null : `${path} is not text`;
    case "integer":
      return Number.isInteger(value) ? null : `${path} is not a whole number`;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : `${path} is not a number`;
    case "boolean":
      return typeof value === "boolean" ? null : `${path} is not true/false`;
    case "null":
      return value === null ? null : `${path} is not empty`;
    default:
      return null;
  }
};

/** Parses a model's JSON answer, also when it is wrapped in ``` fences. */
export const parseJson = (text: string): unknown => {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(trimmed);
};

// Whether a request asks for vegetarian food. AI search's veg filter applies only then (a fixed rule): small
// models turned it on for almost everything ("things for a birthday party", "good sugar"), which hides eggs,
// meat and fish from people who never asked for veg (measured 26 Nov 2026). "non-veg" never counts.
const NON_VEG = /\bnon[\s-]?veg(?:etarian)?\b|नॉन[\s-]?वेज|నాన్[\s-]?వెజ్/gu;
const VEG = /\b(?:veg|vegetarian)\b|eggless|\bno eggs?\b|without eggs?|\bno meat\b|without meat|\bjain\b|satvik|sattvic|saatvik|shakahari|shaakahari|शाकाहार|वेज|శాకాహార|వెజ్/u;
export const asksVeg = (text: string): boolean => VEG.test(text.toLowerCase().replace(NON_VEG, " "));
