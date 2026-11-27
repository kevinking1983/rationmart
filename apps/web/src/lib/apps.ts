import fs from "node:fs";
import path from "node:path";

/** An APK's file name as the system names it (one plain file name), else the default. */
const apkName = (name: string | undefined, fallback: string) => (name && /^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/.test(name) ? name : fallback);

/**
 * The Android apps offered on /download. The APK files sit on the server computer in
 * RATION_APPS_DIR, named as the running system names its apps (RATION_APP_CUSTOMER_FILE,
 * RATION_APP_DELIVERY_FILE; its runner's publish-app puts them there); the website serves them, so
 * no other hosting is needed.
 */
export const APPS = [
  { file: apkName(process.env.RATION_APP_CUSTOMER_FILE, "ration.apk"), name: "RationMart", who: "For customers: order groceries in all three sections.", icon: "🛒", logo: "/logo-mark.png" },
  { file: apkName(process.env.RATION_APP_DELIVERY_FILE, "ration-delivery.apk"), name: "RationMart Delivery", who: "For delivery partners and store staff who deliver.", icon: "🛵" },
] as const;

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
