/** Small helpers shared by the AI features and their tests. */

export type Json = Record<string, unknown>;

/**
 * RATION's own document numbers, as said or typed (any case, spaces or hyphens between the parts),
 * each with its canonical form: letters and digits only (migration 0111). They are not personal
 * data and features need them (track an order, draft a reply to a ticket, read a slip for a purchase
 * order), so redact keeps them. Order matters: the first pattern that matches wins, and a number
 * once found is not looked at again. public.ai_redact (the database's copy, migration 0111) uses the
 * same patterns in the same order.
 */
const pad = (n: string, width: number) => n.padStart(width, "0");
const digits = (s: string) => s.replace(/[^0-9]/g, "");
const SEP = "[ -]";
const NOT_AFTER = "(?<![A-Za-z0-9])";
export const DOCUMENT_NUMBERS: { kind: string; re: RegExp; canonical: (m: string[]) => string }[] = [
  // Influx IDs (stock arrivals, 0052): IN, the location code (letters, then up to 3 digits), YYMM and
  // the number, 4 digits or more: INRC0126110012, also "IN-RC01-2611-0012" or "in rc 01 2611 12".
  {
    kind: "influx",
    re: new RegExp(`${NOT_AFTER}IN${SEP}*([A-Za-z]{1,8})${SEP}?([0-9]{0,3})${SEP}*([23][0-9](?:0[1-9]|1[0-2]))${SEP}*([0-9]{1,7})(?![0-9])`, "i"),
    canonical: (m) => `IN${m[1].toUpperCase()}${m[2]}${m[3]}${pad(m[4], 4)}`,
  },
  // Tickets, invoices and credit notes (core.next_document_number): RTT260000012, RTI26…, RTC26…;
  // all 9 digits grouped any way, or the year and a short number ("rtt 26 12").
  { kind: "ticket", re: new RegExp(`${NOT_AFTER}RT([TIC])((?:${SEP}*[0-9]){9})(?![0-9])`, "i"), canonical: (m) => `RT${m[1].toUpperCase()}${digits(m[2])}` },
  { kind: "ticket", re: new RegExp(`${NOT_AFTER}RT([TIC])${SEP}*([0-9]{2})${SEP}*([0-9]{1,7})(?![0-9])`, "i"), canonical: (m) => `RT${m[1].toUpperCase()}${m[2]}${pad(m[3], 7)}` },
  // Orders (0090): RT, the year and 12 digits, RT26482910365571, grouped any way ("rt 26 4829 1036 5571").
  { kind: "order", re: new RegExp(`${NOT_AFTER}RT((?:${SEP}*[0-9]){14})(?![0-9])`, "i"), canonical: (m) => `RT${digits(m[1])}` },
  // Purchase orders (0037): PO, YYMM and 5 digits, PO261100012 ("po 2611 12").
  {
    kind: "po",
    re: new RegExp(`${NOT_AFTER}PO${SEP}*([0-9]{2})${SEP}?(0[1-9]|1[0-2])${SEP}*([0-9]{1,5})(?![0-9])`, "i"),
    canonical: (m) => `PO${m[1]}${m[2]}${pad(m[3], 5)}`,
  },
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

/** The canonical form of one document number said on its own ("rtt 26 12" -> "RTT260000012"), or null. */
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
 * canonical form ("rt 26 4829 1036 5571" -> "RT26482910365571"), and so are the location codes given
 * (`locations`, "rc 01" -> "RC01"). Each number found is set aside before the personal-data rules
 * run and put back after, so those rules never cut one up. Street addresses (house, flat and door
 * numbers, road numbers) and people's names where the words say so ("my name is", Mr, "my brother
 * Ravi", "Ravi garu") are replaced too (ADDRESS_RULES, NAME_RULES).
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
  for (const [re, to] of [...ADDRESS_RULES, ...NAME_RULES]) s = s.replace(re, to);
  return s.replace(PRIVATE_USE, (c) => kept[c.charCodeAt(0) - 0xe000] ?? "");
};

// console build (r4): street addresses and people's names typed in free text. The same rules, in the
// same order, as public.ai_redact (migration 0165; rvconsole fix, 0169). Names only where the words say
// it is a name, so a product or a brand ("Amul Butter", "Mr Muscle") is never taken out.
// rvconsole (0169): ordinary capitalised words are not a name ("Please Tell Sharma ji" keeps "Please
// Tell"), and an amount or a quantity after "flat" or "cross" is not an address ("flat 50 off", "cross 5 kg").
const NOT_NAMES = "Please|Pls|Plz|Kindly|Tell|Ask|Call|Give|Send|Bring|Deliver|Inform|Contact|Message|Hi|Hello|Hey|Dear|Thanks|Thank|Sir|Madam|Ok|Okay|The|This|That|And|Or|To|For|With|From|Is|Are|Was|Will|Can|Not|No|Yes|My|Our|Your|His|Her|Their";
// Brands sold as "Mr ..." or "Mrs ..." (the catalogue's Mr Muscle): not a person.
const TITLE_BRANDS = "Muscle|Clean|Bectors?";
const NAME_WORD = String.raw`(?!(?:${NOT_NAMES})\b)[A-Z][a-z]+`;
const NAME = String.raw`${NAME_WORD}(?:\s+${NAME_WORD}){0,2}`;
// What follows a number that is an amount or a quantity, not a door or a road.
const NOT_A_DOOR = String.raw`(?![a-z0-9]|\s*%|\s*(?:off|rs|rupees|kg|kgs|g|gm|gms|grams?|l|ltrs?|litres?|liters?|ml|pcs?|pieces?|packs?|packets?|dozen|km)\b)`;
// A building or colony after a flat or door number ("#302, Sai Residency").
const BUILDING = "residency|residence|apartments?|apts?|enclave|towers?|heights|homes|villas?|nagar|colony|complex|layout|society|gardens?|plaza|mansion|manor|court|estate|arcade";
const ADDRESS_RULES: [RegExp, string][] = [
  // A house, flat, plot or door number with its word: "H.No 8-2-293/82", "Flat No. 302", "plot 45", "D.No 4-5".
  [/\b(?:h\.?\s?no|house\s?(?:no|number)|d\.?\s?no|door\s?(?:no|number)?|plot\s?(?:no|number)?|flat\s?(?:no|number|#))\.?\s*[:#-]?\s*[a-z]?-?\d[a-z0-9/-]*/gi, "[address]"],
  // A flat, block, room or house and its number ("flat 302", "Flat-302"; not "flat 20% off" or "flat 50 off").
  [new RegExp(String.raw`\b(?:flat|apartment|apt|block|room|house)(?:\s*-\s*|\s+)[a-z]?-?\d{1,4}[a-z]?${NOT_A_DOOR}`, "gi"), "[address]"],
  // A road, street, lane or cross number: "Road No. 12" (not "cross 5 kg").
  [new RegExp(String.raw`\b(?:road|street|lane|cross)\s*(?:no\.?|number)?\s*#?\d{1,3}[a-z]?${NOT_A_DOOR}`, "gi"), "[address]"],
  // Door numbers written the Hyderabad way, with # first ("#12-3-45", "#4-5/A"; not "#3/4"), then
  // without: "8-2-293/82/A" (three parts and a slash: not "1-2/kg").
  [/#\s?\d{1,2}-\d{1,3}(?:-\d{1,4}(?:\/[a-z0-9]+)*|(?:\/[a-z0-9]+)+)/gi, "[address]"],
  [/(?<![a-z0-9/-])\d{1,2}-\d{1,3}-\d{1,4}(?:\/[a-z0-9]+)+/gi, "[address]"],
  // A flat or door number and its building: "#302, Sai Residency", "Flat 302, Sai Krupa Apartments".
  [new RegExp(String.raw`(?:#\s?\d{1,4}[a-z]?|\[address\])\s*,?\s*(?:[a-z]+\s+){0,2}(?:${BUILDING})\b`, "gi"), "[address]"],
];
const NAME_RULES: [RegExp, string][] = [
  [new RegExp(String.raw`\b(?:Mr|Mrs|Ms|Smt|MR|MRS|MS|SMT)\.?\s+(?!(?:${TITLE_BRANDS})\b)${NAME}`, "g"), "[name]"],
  // "my name is", "mera naam"; "Name:" only at the start of a line (not "Brand name: Tata Salt").
  [new RegExp(String.raw`\b([Mm]y name is|[Mm]era naam)\s+(?:${NAME}|[a-z]+)`, "g"), "$1 [name]"],
  [new RegExp(String.raw`(^|\n)([ \t]*[Nn]ame[ \t]*:)[ \t]*(?:${NAME}|[a-z]+)`, "g"), "$1$2 [name]"],
  [new RegExp(String.raw`\b([Mm]y|[Oo]ur)\s+(husband|wife|son|daughter|brother|sister|mother|father|mom|mum|dad|friend|neighbour|neighbor|maid|driver|uncle|aunt|cousin|colleague|tenant|landlord)\s+${NAME}`, "g"), "$1 $2 [name]"],
  [new RegExp(String.raw`\b${NAME}\s+(?:garu|ji|Garu|Ji)\b`, "g"), "[name]"],
];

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
