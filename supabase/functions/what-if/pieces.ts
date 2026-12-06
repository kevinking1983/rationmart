/**
 * What-if in pieces (aiwait build; To-discuss #317 and #318). One request may only use so much of the server's time,
 * and 500 simulated weeks (the start) went over it on the test stack. So the page asks for the try a piece at a
 * time: at most 100 weeks a piece (each piece starts at its own week's random start, weekSeed), then the drivers
 * ("what moves this answer most") in pieces of about the same work, and last it sends the pieces back to be put
 * together and recorded. Week w always gets the same draws, so the weeks put back together are the very weeks one
 * run makes: the same answer as one run (resultOf over all the weeks).
 *
 * The function keeps nothing between requests, so each piece comes back signed (HMAC-SHA256 with a key only the
 * function has, derived from the service key) together with a fingerprint of the try's inputs. The last request
 * checks every signature and that the inputs are still the same (else INPUTS_CHANGED: the values changed while it
 * ran), so what is recorded is what the simulation worked out, not what a page sent.
 */
import { HttpError } from "../_shared/http.ts";
import {
  type Driver,
  driverLines,
  driverWeeks,
  type Figures,
  type ModelInput,
  type ModelResult,
  resultOf,
  simulatedWeeks,
  sureKeys,
  weekFigures,
  weekSeed,
} from "./model.ts";

/** The weeks in one piece (the owner's 100). */
export const PIECE_WEEKS = 100;

/** What one piece does: a run of weeks, or the drivers' lines of some unsure assumptions. */
export type PiecePlan = { part: "weeks"; from: number; to: number } | { part: "drivers"; keys: string[] };

/**
 * The pieces of a try: the weeks in runs of PIECE_WEEKS, then the drivers, as many to a piece as make about
 * PIECE_WEEKS weeks of work (each line runs its weeks twice, tried only: about the work of that many whole weeks).
 */
export const planOf = (input: ModelInput): PiecePlan[] => {
  const weeks = simulatedWeeks(input);
  const plan: PiecePlan[] = [];
  for (let from = 0; from < weeks; from += PIECE_WEEKS) plan.push({ part: "weeks", from, to: Math.min(weeks, from + PIECE_WEEKS) });
  const keys = sureKeys(input);
  const each = Math.max(1, Math.floor(PIECE_WEEKS / Math.max(1, driverWeeks(input, weeks))));
  for (let i = 0; i < keys.length; i += each) plan.push({ part: "drivers", keys: keys.slice(i, i + each) });
  return plan;
};

/** A piece's figures by column ({names, t: [column per name], b: ...}), smaller than one object per week. */
export interface Columns {
  names: string[];
  t: number[][];
  b: number[][];
}

export type PieceData =
  | { part: "weeks"; from: number; to: number; /** The piece's random start: the seed of its first week. */ start: number; figures: Columns }
  | { part: "drivers"; keys: string[]; drivers: Driver[] };

/** A piece as the function answers it and the page sends it back. */
export interface SignedPiece {
  piece: number;
  pieces: number;
  /** The fingerprint of the try's inputs (inputsCheck). */
  check: string;
  data: PieceData;
  sig: string;
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");

/** SHA-256 of the try's model input (the change, the weeks, the assumptions, the stores, the real figures). */
export const inputsCheck = async (input: ModelInput): Promise<string> =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input))));

/** The signing key: SHA-256 of the service key and ":what-if-pieces" ("" without a service key: pieces refused). */
export const pieceKey = async (serviceKey: string | null | undefined): Promise<string> =>
  serviceKey ? hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${serviceKey}:what-if-pieces`))) : "";

const signText = (p: Omit<SignedPiece, "sig">) => `${p.piece}|${p.pieces}|${p.check}|${JSON.stringify(p.data)}`;

const hmac = async (secret: string, text: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
};

const toColumns = (t: Figures[], b: Figures[]): Columns => {
  const names = Object.keys(t[0] ?? {});
  return { names, t: names.map((n) => t.map((x) => x[n])), b: names.map((n) => b.map((x) => x[n])) };
};

const fromColumns = (c: Columns): { t: Figures[]; b: Figures[] } => {
  const rows = (cols: number[][]) => (cols[0] ?? []).map((_, w) => Object.fromEntries(c.names.map((n, i) => [n, cols[i][w]])));
  return { t: rows(c.t), b: rows(c.b) };
};

/** Works out piece k of the try and signs it. BAD_REQUEST for a piece the try does not have. */
export const runPiece = async (input: ModelInput, k: number, secret: string): Promise<SignedPiece> => {
  if (!secret) throw new HttpError(500, "NOT_SET_UP", "What-if cannot sign its pieces on this server.");
  const plan = planOf(input);
  const p = plan[k];
  if (!p) throw new HttpError(400, "BAD_REQUEST");
  let data: PieceData;
  if (p.part === "weeks") {
    const { t, b } = weekFigures(input, p.from, p.to);
    data = { part: "weeks", from: p.from, to: p.to, start: weekSeed(input, p.from), figures: toColumns(t, b) };
  } else {
    data = { part: "drivers", keys: p.keys, drivers: driverLines(input, p.keys) };
  }
  const unsigned = { piece: k, pieces: plan.length, check: await inputsCheck(input), data };
  return { ...unsigned, sig: await hmac(secret, signText(unsigned)) };
};

/** What the record keeps of the pieces: each run of weeks with its random start, and the drivers' pieces. */
export interface PiecesLog {
  size: number;
  weeks: { from: number; to: number; start: number }[];
  drivers: number;
}

/**
 * Puts the pieces back together into the try's results (the same as one run). The pieces must be the try's own,
 * all of them, signed here, made from the inputs as they are now: BAD_REQUEST, or INPUTS_CHANGED (409) when the
 * values changed while it ran.
 */
export const combinePieces = async (input: ModelInput, raw: unknown, secret: string): Promise<{ results: ModelResult; log: PiecesLog }> => {
  if (!secret) throw new HttpError(500, "NOT_SET_UP", "What-if cannot check its pieces on this server.");
  const plan = planOf(input);
  if (!Array.isArray(raw) || raw.length !== plan.length) throw new HttpError(400, "BAD_REQUEST");
  const check = await inputsCheck(input);
  const pieces = [...(raw as SignedPiece[])].sort((x, y) => Number(x?.piece) - Number(y?.piece));
  for (let k = 0; k < plan.length; k++) {
    const p = pieces[k];
    if (!p || typeof p !== "object" || p.piece !== k || p.pieces !== plan.length || typeof p.sig !== "string" || !p.data) throw new HttpError(400, "BAD_REQUEST");
    if ((await hmac(secret, signText({ piece: p.piece, pieces: p.pieces, check: p.check, data: p.data }))) !== p.sig) throw new HttpError(400, "BAD_REQUEST");
    if (p.check !== check) throw new HttpError(409, "INPUTS_CHANGED", "The values changed while the try ran. Try again.");
    if (p.data.part !== plan[k].part) throw new HttpError(400, "BAD_REQUEST");
  }
  const t: Figures[] = [];
  const b: Figures[] = [];
  const drivers: Driver[] = [];
  const log: PiecesLog = { size: PIECE_WEEKS, weeks: [], drivers: 0 };
  for (const p of pieces) {
    if (p.data.part === "weeks") {
      const f = fromColumns(p.data.figures);
      t.push(...f.t);
      b.push(...f.b);
      log.weeks.push({ from: p.data.from, to: p.data.to, start: p.data.start });
    } else {
      drivers.push(...p.data.drivers);
      log.drivers++;
    }
  }
  if (t.length !== simulatedWeeks(input)) throw new HttpError(400, "BAD_REQUEST");
  return { results: resultOf(input, t, b, drivers), log };
};
