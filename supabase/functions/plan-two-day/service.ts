/**
 * The database's own calls (the nightly jobs) carry the server's service key. riders build (5 Dec 2026,
 * r2): with the key missing from the server's settings, the old check compared the caller's header with
 * "Bearer undefined", which anyone could send; now a missing key refuses every call, as assign-riders does.
 */
export const isServiceCall = (authorization: string | null, serviceKey: string | undefined): boolean =>
  !!serviceKey && (authorization ?? "") === `Bearer ${serviceKey}`;
