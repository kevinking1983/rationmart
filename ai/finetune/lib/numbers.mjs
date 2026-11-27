/**
 * RATION's numbers in the training data, as production makes them since migration 0111: letters and
 * digits only (orders RT26482910365571, tickets RTT260000012, purchase orders PO261100012), and the
 * ways a person says or types them, which production's redaction (util.ts redact) writes back in
 * RATION's form before the model sees them.
 */
const pad = (n, w) => String(n).padStart(w, "0");

/** An order number: RT, the financial year and 12 random-looking digits (migration 0090's rule). */
export const orderNumber = (r, year = "26") => `RT${year}${pad(r.int(0, 999999), 6)}${pad(r.int(0, 999999), 6)}`;
/** A help request (ticket) number: RTT, the financial year and 7 digits. */
export const ticketNumber = (r, year = "26", max = 99999) => `RTT${year}${pad(r.int(1, max), 7)}`;
/** A purchase order number: PO, YYMM and 5 digits. */
export const poNumber = (r, yymm, max = 999) => `PO${yymm}${pad(r.int(1, max), 5)}`;

/**
 * A number with spaces between its parts, as said ("RT 26 4829 1036 5571", "RTT 26 0000012",
 * "PO 2611 00012"), and the same with the serial's leading zeros dropped ("RTT 26 12", "PO 2611 12").
 */
export const spacedNumber = (n) => {
  let m;
  if ((m = /^(RT[TIC])(\d{2})(\d{7})$/.exec(n))) return [`${m[1]} ${m[2]} ${m[3]}`, `${m[1]} ${m[2]} ${Number(m[3])}`];
  if ((m = /^(PO)(\d{4})(\d{5})$/.exec(n))) return [`${m[1]} ${m[2]} ${m[3]}`, `${m[1]} ${m[2]} ${Number(m[3])}`];
  if ((m = /^(RT)(\d{2})(\d{4})(\d{4})(\d{4})$/.exec(n))) {
    const s = `${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}`;
    return [s, `${m[1]}${m[2]}-${m[3]}${m[4]}${m[5]}`];
  }
  return [n, n];
};

/** A number as typed or said: as written, in small letters, with spaces, or shortened (small letters). */
export const sayNumber = (r, n) => {
  const [spaced, short] = spacedNumber(n);
  return r.weighted([[n, 6], [n.toLowerCase(), 2], [spaced, 1], [short.toLowerCase(), 1]]);
};
