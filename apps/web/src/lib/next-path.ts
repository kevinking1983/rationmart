/**
 * Where to go after login (`/login?next=...`): only a path on this website. Anything else, such as
 * `https://other.site`, `//other.site`, `/\other.site` or `javascript:...`, goes to the home page,
 * so a link to our login page can never send someone on to another site (an open redirect).
 */
export const safeNextPath = (next: string | null | undefined): string => {
  if (!next || next.length > 2000) return "/";
  // One leading slash, then not a second slash or backslash (browsers read "//" and "/\" as another
  // host), and no control characters or backslashes anywhere (browsers drop or rewrite those).
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  // The browser's own reading of it must stay on this site.
  const base = "https://same.site.invalid";
  try {
    const url = new URL(next, base);
    if (url.origin !== base) return "/";
    // Back to the login page itself would leave a signed-in person there.
    if (url.pathname === "/login" || url.pathname.startsWith("/login/")) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
};
