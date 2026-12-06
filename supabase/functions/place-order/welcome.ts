/**
 * sources build (0190, review point 152): one welcome offer per home. While its switch is On, place_order refuses a
 * first-order coupon to a second account at a home that already had a welcome benefit (WELCOME_USED_AT_HOME). The
 * refusal rolls the order back, so the server notes it here for Console > Coupons' list of refusals
 * (welcome_refusal_note works it out again; a note that cannot be written never changes the customer's answer).
 */
export const WELCOME_REFUSED = "WELCOME_USED_AT_HOME";

/** Whether place_order's error is the welcome offer refused at a shared home. */
export const isWelcomeRefusal = (message: string | null | undefined): boolean => (message ?? "").split(":")[0].trim() === WELCOME_REFUSED;

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }> };

/** Notes the refusal (service role only); errors are logged, never thrown. */
export const noteWelcomeRefusal = async (db: Rpc, userId: string, addressId: string, couponCode: string | null | undefined): Promise<void> => {
  try {
    const { error } = await db.rpc("welcome_refusal_note", { p_user_id: userId, p_address_id: addressId, p_coupon_code: couponCode ?? null });
    if (error) console.error("could not note the welcome refusal:", error.message);
  } catch (e) {
    console.error("could not note the welcome refusal:", e instanceof Error ? e.message : e);
  }
};
