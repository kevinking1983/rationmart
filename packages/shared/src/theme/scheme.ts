/**
 * The redesign's palette (mockup of 28 Nov 2026): one set of names, two colour sets. Every screen
 * keeps exactly the same layout in dark; only these values change (the owner's rule 6).
 *
 * Read docs/design-system.md before using them. The pairs that carry text are measured in
 * scripts/theme-contrast.test.mjs (WCAG 4.5:1 in both modes); two light values sit a shade darker
 * than the mockup's so they pass on mint and cream too:
 * - muted #5f6b60 (mockup #667267: 4.3:1 on mint, 4.5:1 on cream)
 * - mintInk #367551 (mockup #3d805a: 4.0:1 on mint)
 */

/** Light / Dark chosen by hand, or Auto: follow the phone (the browser on the website). */
export type AppearanceMode = "light" | "dark" | "auto";
export type ColorScheme = "light" | "dark";

export interface ThemeColors {
  /** The screen behind everything: ivory in light. */
  page: string;
  /** Cards, sheets, the tab bar, inputs. */
  card: string;
  /** Card borders and dividers between blocks. */
  line: string;
  /** Hairlines inside a card (between rows of a list). */
  lineSoft: string;
  /** A sunken track: the Segmented control's background, disabled buttons, skeleton rows. */
  sunken: string;
  /** Body text and titles. */
  ink: string;
  /** Secondary text: subtitles, sizes, struck MRP, inactive tabs. */
  muted: string;
  /** Filled green: buttons, the home header, steppers, the View cart pill. Stays green in dark. */
  primary: string;
  /** Green as text, icons, links and outlines (ADD, "See all", the active tab). */
  primaryInk: string;
  /** Deep green blocks (season banner, the closing brand slip's background). Same in both modes. */
  primaryDark: string;
  /** Text and icons on primary, primaryDark and danger. */
  onPrimary: string;
  /** Secondary text on primary or primaryDark (the header's "10 MIN · Madhapur"). */
  onPrimaryMuted: string;
  /** Mint tint: tags such as "Your regular", the monthly ration tile, photo placeholders. */
  mint: string;
  /** Green text on page or card for good news: "12% OFF on MRP", eyebrows, the veg mark. */
  mintInk: string;
  /** Cream tint: combos, the handwritten list tile, "+ Drumsticks" chips. */
  cream: string;
  /** Gold as text: "Lowest in 30 days", eyebrows on cream, "Few left". */
  goldInk: string;
  /** Filled gold: the voice button, "Request it", the gold tag. Never text. */
  gold: string;
  /** Text and icons on gold (dark ink in both modes). */
  onGold: string;
  /** Gold text on primary or primaryDark (the season banner's eyebrow). Same in both modes. */
  goldOnGreen: string;
  /** Filled red: a destructive button, an "urgent" badge (onPrimary text). */
  danger: string;
  /** Red as text: errors, "Sold out", "Sign out". */
  dangerInk: string;
  /** Red tint behind dangerInk. */
  dangerTint: string;
  /** Behind a sheet or dialog. */
  overlay: string;
  /** Loading placeholders. */
  skeleton: string;
  /** The colour of shadows (cards barely use them; the View cart pill and sheets do). */
  shadow: string;
  /** The veg and non-veg marks on a product photo. */
  veg: string;
  nonVeg: string;
}

export const lightColors: ThemeColors = {
  page: "#fffcf6",
  card: "#ffffff",
  line: "#e6e2d8",
  lineSoft: "#efece4",
  sunken: "#f3f1ea",
  ink: "#202820",
  muted: "#5f6b60",
  primary: "#20543b",
  primaryInk: "#20543b",
  primaryDark: "#123c2d",
  onPrimary: "#ffffff",
  onPrimaryMuted: "#cfe5d6",
  mint: "#e4efe8",
  mintInk: "#367551",
  cream: "#fbf1dc",
  goldInk: "#8a6420",
  gold: "#d9a441",
  onGold: "#202820",
  goldOnGreen: "#e3b862",
  danger: "#b42318",
  dangerInk: "#b42318",
  dangerTint: "#fbe9e7",
  overlay: "rgba(18, 60, 45, 0.55)",
  skeleton: "#ece9e1",
  shadow: "#123c2d",
  veg: "#367551",
  nonVeg: "#8b3a1a",
};

export const darkColors: ThemeColors = {
  page: "#0f1612",
  card: "#18221c",
  line: "#2b3a31",
  lineSoft: "#223029",
  sunken: "#111a15",
  ink: "#e8eee9",
  muted: "#a3b0a6",
  primary: "#20543b",
  primaryInk: "#7cc79a",
  primaryDark: "#123c2d",
  onPrimary: "#ffffff",
  onPrimaryMuted: "#cfe5d6",
  mint: "#22302a",
  mintInk: "#a6dcb9",
  cream: "#2a2312",
  goldInk: "#e3b862",
  gold: "#d9a441",
  onGold: "#202820",
  goldOnGreen: "#e3b862",
  danger: "#b42318",
  dangerInk: "#ff8a80",
  dangerTint: "#3a1d1a",
  overlay: "rgba(0, 0, 0, 0.6)",
  skeleton: "#22302a",
  shadow: "#000000",
  veg: "#a6dcb9",
  nonVeg: "#f0a27a",
};

export const themeColors: Record<ColorScheme, ThemeColors> = { light: lightColors, dark: darkColors };

/** The scheme to draw: the mode chosen, or with Auto what the phone or browser says (light when it says nothing). */
export const resolveScheme = (mode: AppearanceMode, system: ColorScheme | null | undefined): ColorScheme =>
  mode === "auto" ? (system === "dark" ? "dark" : "light") : mode;

/** Easy mode (bigger text, fewer buttons): text and touch targets grow by this much. */
export const EASY_SCALE = 1.2;

/**
 * The type scale of the mockup, in px (Inter on the website and Console, the system font in the
 * apps). Weights: 800 for titles and prices, 900 for the big numbers and the brand line.
 */
export const typeScale = {
  /** Tags on photos ("Top rated"), tiny captions. */
  micro: 10,
  /** Sizes, "10 mins · 4 left", eyebrows. */
  small: 11,
  /** Subtitles under a section title, captions. */
  caption: 12,
  /** Buttons, list rows, the cart's lines. */
  label: 13,
  /** Body text. */
  body: 14,
  /** Card titles ("Toor Dal, Oil and Rice"), prices on a product card. */
  cardTitle: 15,
  /** A plain screen header ("Checkout"). */
  heading: 17,
  /** Section titles ("Buy again"). */
  section: 18,
  /** Big titles on a banner ("Warm staples for cold mornings"). */
  title: 20,
  /** Big numbers (savings). */
  display: 26,
  /** The closing brand line. */
  brand: 40,
} as const;
export type TypeStep = keyof typeof typeScale;

/** Corners of the mockup. */
export const shape = {
  /** Tags on photos and small chips. */
  tag: 6,
  /** ADD and other small buttons. */
  button: 10,
  /** Product cards, small boxes, inputs. */
  card: 14,
  /** Bigger cards and grouped settings boxes. */
  box: 16,
  /** Tiles in a rail ("Today for you"), banners. */
  tile: 18,
  /** The home header's bottom corners, bottom sheets. */
  sheet: 22,
  pill: 999,
} as const;

/** The smallest touch target (Easy mode multiplies it by EASY_SCALE). */
export const TOUCH_MIN = 44;
