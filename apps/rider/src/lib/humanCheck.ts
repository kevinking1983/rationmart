/**
 * "Are you human?" (Cloudflare Turnstile, owner's point 61) for this app's login-code request.
 *
 * STUB. In an app the check runs in a web view showing the website's /human-check page, which posts
 * back a token (humanCheckPageUrl and humanCheckToken in @ration/api). This app does not have
 * react-native-webview yet, so it never has a token and its code requests go without one, exactly
 * as before. While the check is off in the login service (no TURNSTILE keys in the settings file)
 * nothing changes. Do not switch it on until an app build with the web view is out: an app without
 * it cannot log in then (it shows "Please update the app", loginCodeError). docs/RUNBOOK.md has the steps.
 *
 * To finish it: `npx expo install react-native-webview`, set EXPO_PUBLIC_TURNSTILE_SITE_KEY and
 * EXPO_PUBLIC_SITE_URL in the EAS environment, and have getCaptchaToken show
 *   <WebView source={{ uri: humanCheckPageUrl(siteUrl) }} onMessage={(e) => resolve(humanCheckToken(e.nativeEvent.data))} />
 * in a modal, resolving with the token (a token works once: ask again for every code request).
 */
export const HUMAN_CHECK_IN_APP = false;

/** The token for the next code request, or null (always null until the web view is built). */
export const getCaptchaToken = async (): Promise<string | null> => null;
