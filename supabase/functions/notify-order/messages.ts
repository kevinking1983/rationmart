/**
 * "We deliver here now": the one message a customer on the area waitlist gets when an admin
 * notifies the waitlist for a new store's area (admin_notify_area_waitlist, migration 0084).
 */
export const areaOpenMessage = (kind: string, area: string | null): { title: string; body: string } => {
  const where = area?.trim() ? ` to ${area.trim()}` : " where you asked";
  return kind === "godown"
    ? { title: "We deliver here now", body: `RATION now delivers${where}, in 2 days. Open the app to start shopping.` }
    : { title: "We deliver here now", body: `RATION now delivers${where} in minutes. Open the app to start shopping.` };
};
