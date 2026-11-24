import { appPathFor } from "@ration/api";

/**
 * A website link opened in the app (Android app links: a shared product or order): the matching
 * screen. Anything unexpected opens the home screen rather than crash.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return appPathFor(path);
  } catch {
    return "/";
  }
}
