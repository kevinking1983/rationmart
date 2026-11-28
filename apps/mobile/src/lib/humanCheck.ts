/**
 * "Are you human?" (Cloudflare Turnstile, owner's point 61) in this app: NOT asked (decided 28 Nov
 * 2026: the check is on for the website and the Console only). The app's code requests go straight
 * to the login service without a token (requestLoginCode in @ration/api, from (auth)/login.tsx and
 * (auth)/otp.tsx), and the login service's own check ([auth.captcha]) is never switched on by the
 * runner, so the app is never refused for it. Should it be switched on by hand anyway, the app says
 * plainly that logging in from the app is paused (HUMAN_CHECK_APP_UPDATE) instead of breaking.
 *
 * For later (an app build with react-native-webview, a new native module, so a Play Store version):
 * show the website's /human-check page in a web view and take the token it posts back
 *   <WebView source={{ uri: humanCheckPageUrl(siteUrl) }} onMessage={(e) => resolve(humanCheckToken(e.nativeEvent.data))} />
 * then send it with the code request (a token works once: ask again for every code request).
 */
export const HUMAN_CHECK_IN_APP = false;

/** The token for the next code request: always null (the app does not ask for the check). */
export const getCaptchaToken = async (): Promise<string | null> => null;
