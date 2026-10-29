import fs from "node:fs";
import path from "node:path";

/**
 * The Android apps offered on /download. The APK files sit on the server computer in
 * RATION_APPS_DIR (the test environment uses infra/test-env/apps, filled by
 * `npm run test-env -- publish-app`); the website serves them, so no other hosting is needed.
 */
export const APPS = [
  { file: "ration-test.apk", name: "RATION", who: "For customers: order groceries in all three sections.", icon: "🛒", logo: "/logo-mark.png" },
  { file: "ration-delivery-test.apk", name: "RATION Delivery", who: "For delivery partners and store staff who deliver.", icon: "🛵" },
] as const;

export type AppFile = (typeof APPS)[number]["file"];

const dir = () => process.env.RATION_APPS_DIR ?? "";

/** The APK on disk, when it is there. */
export const appFile = (file: string): { path: string; size: number; updated: Date } | null => {
  if (!dir() || !APPS.some((a) => a.file === file)) return null;
  const full = path.join(dir(), file);
  try {
    const st = fs.statSync(full);
    return st.isFile() ? { path: full, size: st.size, updated: st.mtime } : null;
  } catch {
    return null;
  }
};
