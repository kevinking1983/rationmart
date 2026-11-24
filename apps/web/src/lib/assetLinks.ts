/**
 * Android app links (/.well-known/assetlinks.json): which app may open this website's product and
 * order links. Only fingerprints written as 32 colon-separated hex pairs count.
 */
export const assetLinks = (appId: string | undefined, fingerprints: string | undefined) => {
  const prints = (fingerprints ?? "").split(",").map((f) => f.trim().toUpperCase()).filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));
  if (!appId || !prints.length) return [];
  return [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: appId, sha256_cert_fingerprints: prints } }];
};
