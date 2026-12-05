# RationMart design system

The redesign's foundation (approved mockup of 28 Nov 2026). Every screen in the customer app, the
website, the Console and the delivery app is written against what this page describes. Follow it
word for word; if something you need is missing, add it here and in the code together.

## The owner's rules (apply on every screen)

1. **Value first.** The top of a screen and the first places in a row are for what helps the
   customer shop, save and come back. Settings (dark mode, Easy mode) live in Account > Settings.
2. **Never empty.** A row with too few items hides itself (title included); no blank boxes, no
   white space at the end of a screen. Use `Rail`, `Grid` and `EmptyHidden`.
3. **Warm words that never poke** ("Time to top up?", not "about 2 days left"); attractive but never
   untrue: only claims the data backs ("Lowest in 30 days" only when the price history says so).
4. **AI suggests, people decide.** Everything from AI carries `AiBadge` (with Report in the apps and
   on the website) and Accept / Edit / Reject (or Add / Skip) beside it.
5. **One design, both places.** The website has what the app has; Console 1 = Console 2.
6. **Dark mode: one set of screens, two colour sets.** The layout never changes in dark; only the
   colours do. Light / Dark / Auto (Auto follows the phone or browser).

## 1. Colours

One palette, the same names in light and dark: `packages/shared/src/theme/scheme.ts`
(`lightColors`, `darkColors`, `themeColors`, type `ThemeColors`). The website and the Console hold the
same values as CSS variables; `scripts/theme-contrast.test.mjs` fails if the three copies differ or a
text pair drops under 4.5:1.

| Name | Light | Dark | Use |
|---|---|---|---|
| `page` | #fffcf6 | #0f1612 | The screen behind everything (ivory) |
| `card` | #ffffff | #18221c | Cards, sheets, the tab bar, inputs |
| `line` | #e6e2d8 | #2b3a31 | Card borders, dividers between blocks |
| `lineSoft` | #efece4 | #223029 | Hairlines between rows inside a card |
| `sunken` | #f3f1ea | #111a15 | Segmented track, disabled buttons; the Console's page |
| `ink` | #202820 | #e8eee9 | Body text and titles |
| `muted` | #5f6b60 | #a3b0a6 | Subtitles, sizes, struck MRP, inactive tabs |
| `primary` | #20543b | #20543b | Filled green: buttons, the home header, steppers, View cart |
| `primaryInk` | #20543b | #7cc79a | Green as text, icons, links, outlines (ADD, "See all", active tab) |
| `primaryDark` | #123c2d | #123c2d | Deep green blocks (season banner, the closing brand slip) |
| `onPrimary` | #ffffff | #ffffff | Text and icons on primary, primaryDark, danger |
| `onPrimaryMuted` | #cfe5d6 | #cfe5d6 | Secondary text on green ("10 MIN · Madhapur") |
| `mint` | #e4efe8 | #22302a | Mint tint: "Your regular", monthly ration tile, photo placeholders |
| `mintInk` | #367551 | #a6dcb9 | Good-news green text: "12% OFF on MRP", eyebrows, the veg mark |
| `cream` | #fbf1dc | #2a2312 | Cream tint: combos, the handwritten list tile, "+ Drumsticks" |
| `goldInk` | #8a6420 | #e3b862 | Gold as text: "Lowest in 30 days", "Few left" |
| `gold` | #d9a441 | #d9a441 | Filled gold: the voice button, "Request it", gold tags. Never text |
| `onGold` | #202820 | #202820 | Text and icons on gold (dark in both modes) |
| `goldOnGreen` | #e3b862 | #e3b862 | Gold text on primary / primaryDark (a banner's eyebrow) |
| `danger` | #b42318 | #b42318 | Filled red: destructive button, "urgent" badge |
| `dangerInk` | #b42318 | #ff8a80 | Red text: errors, "Sold out", "Sign out" |
| `dangerTint` | #fbe9e7 | #3a1d1a | Behind red text |
| `overlay` | rgba(18,60,45,.55) | rgba(0,0,0,.6) | Behind sheets and dialogs |
| `skeleton` | #ece9e1 | #22302a | Loading placeholders |
| `shadow` | #123c2d | #000000 | Shadow colour (View cart pill, sheets) |
| `veg` / `nonVeg` | #367551 / #8b3a1a | #a6dcb9 / #f0a27a | The veg marks on photos |

Two light values are a shade darker than the mockup's so text passes 4.5:1 on mint and cream too:
`muted` #5f6b60 (mockup #667267) and `mintInk` #367551 (mockup #3d805a). Nobody can see the
difference; screen readers' users with low vision can.

### Which text on which surface

Only these pairs are measured; do not invent others.

| Text | On |
|---|---|
| `ink`, `muted` | page, card, mint, cream, sunken |
| `primaryInk` | page, card, mint, sunken |
| `mintInk` | page, card, mint |
| `goldInk` | page, card, cream |
| `dangerInk` | page, card, dangerTint |
| `onPrimary`, `onPrimaryMuted`, `goldOnGreen` | primary, primaryDark (`onPrimary` also on danger) |
| `onGold` | gold |

Rules of thumb: green **text** is always `primaryInk` (never `primary`, which is a fill and is
unreadable on dark); a filled green button is `primary` with `onPrimary`; gold is a fill, its text is
`goldInk`; anything sitting on the green header uses `onPrimary` / `onPrimaryMuted`.

### The old names

`colors` (in `@ration/shared`) is the light palette screens used before the redesign. It stays, with
its light values, so unconverted screens keep working; **new code never reads `colors`.** When you
convert a screen, map:

| Old (`colors.` / Tailwind) | New (`c.` / Tailwind) |
|---|---|
| `background` / `bg-ivory` | `page` / `bg-page` |
| `surface` / `bg-surface` | `card` / `bg-card` |
| `surfaceMuted` / `bg-surface-muted` | `sunken` / `bg-sunken` |
| `border` / `border-border` | `line` / `border-line` |
| `divider` / `divide-divider` | `lineSoft` / `divide-line-soft` |
| `text` / `text-ink` | `ink` / `text-ink` |
| `textMuted` / `text-muted` | `muted` / `text-muted` |
| `primary` as text or icon / `text-primary` | `primaryInk` / `text-primary-ink` |
| `primary` as a fill / `bg-primary` | `primary` / `bg-primary` |
| `primaryLight`, `success` / `text-success` | `mintInk` / `text-mint-ink` |
| `primaryTint`, `successTint` / `bg-primary-tint` | `mint` / `bg-mint` |
| `accent` / `bg-accent` | `gold` / `bg-gold` |
| `accentTint` / `bg-accent-tint` | `cream` / `bg-cream` |
| `goldText` / `text-gold-text` | `goldInk` / `text-gold-ink` |
| `textOnPrimary`, `textOnDark` / `text-white` | `onPrimary` / `text-on-primary` |
| `textOnAccent` (on gold) / `text-ink` on gold | `onGold` / `text-on-gold` |
| `danger` as text / `text-danger` | `dangerInk` / `text-danger-ink` |
| `danger` as a fill / `bg-danger` | `danger` / `bg-danger` |
| `dangerTint` | `dangerTint` / `bg-danger-tint` |

## 2. Type, corners, spacing

`typeScale` (px, `scheme.ts`): `micro` 10 (photo tags) · `small` 11 (sizes, "10 mins · 4 left",
eyebrows) · `caption` 12 (subtitles) · `label` 13 (buttons, rows) · `body` 14 · `cardTitle` 15 (card
titles, prices on a page) · `heading` 17 (a plain screen header) · `section` 18 (section titles) ·
`title` 20 (banner titles) · `display` 26 (big numbers) · `brand` 40 (the closing brand line).
Weights: 600 for small labels, 800 (`heavy`) for titles, prices and ADD, 900 (`black`) for big
numbers and the brand line. The apps use the phone's system font; the website and Console use Inter.

`shape` (corners): `tag` 6 · `button` 10 · `card` 14 (product cards, small boxes) · `box` 16
(cards, settings groups) · `tile` 18 (rail tiles, banners) · `sheet` 22 (bottom sheets, the header's
bottom corners) · `pill` 999.

Spacing (`spacing`): 2, 4, 8, 12, 16, 20, 24, 32; `gutter` 16 is a screen's side margin, `section`
24 the gap above a section title. Grids of cards: 12 side padding, 8 between cards; rails: 16 side
padding, 10 between items.

## 3. Customer app (apps/mobile)

### The theme

- `src/stores/appearance.ts`: `useAppearanceStore` with `mode: "light" | "dark" | "auto"` (default
  `auto`) and `easyMode: boolean` (default off), saved on the phone. Account > Settings shows them
  as rows of its Settings group (`src/app/(tabs)/account.tsx`, with `components/account/SettingsList`).
- `src/lib/theme.tsx` (also exported from `@/constants/theme`): `ThemeProvider` (in
  `src/app/_layout.tsx`), `useTheme()`, `makeStyles()`, `ThemedStatusBar`, `useLightStatusBar()`.
- `useTheme()` returns `{ colors, dark, scheme, mode, easyMode, scale, type, fs, touch, space, radius, key }`:
  `colors` is the current `ThemeColors`; `scale` is 1 or 1.2 in Easy mode; `type.section` etc. is the
  type scale already scaled; `fs(13)` scales any size; `touch` is the smallest touch target (44,
  53 in Easy mode).
- The status bar, the window behind the screens (`expo-system-ui`) and React Navigation's colours
  follow the theme. A screen with a green or dark header calls `useLightStatusBar()` (from
  `@/lib/statusBar` or `@/lib/theme`).
- **Auto** reads the phone with `useColorScheme()`. `app.json` now says `"userInterfaceStyle":
  "automatic"`, but that is native: it takes effect with the next Play Store version. Until then the
  phone always answers "light", so Auto behaves like Light; Light and Dark chosen by hand work in
  today's version (an over-the-air update).
- The Android navigation bar sits edge to edge over our page / tab bar colour and Android picks its
  button colour; setting it by hand needs `expo-navigation-bar`, a new native module (not added: the
  redesign must reach phones over the air).

### Writing a themed screen

```tsx
import { StyleSheet, View } from "react-native";

import { Card, Rail, Screen, SectionHead, Typography } from "@/components/ui";
import { ProductCard } from "@/components/catalog/ProductCard";
import { makeStyles, useTheme } from "@/lib/theme";

// Built once per look (light, dark, each with Easy mode), so the screen stays fast.
const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    tile: { backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: t.radius.tile, padding: 14 },
    eyebrow: { color: c.mintInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.5 },
  }),
);

export default function Thing() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  return (
    <Screen padded={false}>
      <View style={s.tile}>
        <Typography style={s.eyebrow}>TIME TO TOP UP?</Typography>
        <Typography variant="cardTitle">Toor Dal, Oil and Rice</Typography>
        <Typography variant="caption" tone="muted">Your usual staples, in one tap</Typography>
      </View>
      {/* Easy mode: fewer buttons; this screen decides which rows go. */}
      {easyMode ? null : (
        <Rail
          items={products}
          head={{ title: "Buy again", subtitle: "Your regulars, one tap away", onAction: openAll }}
          keyOf={(p) => p.id}
          renderItem={(p) => <ProductCard product={p} tag={{ label: "Your regular", tone: "mint" }} />}
        />
      )}
    </Screen>
  );
}
```

Never write a hex colour or `colors.` in a converted screen; never put a colour in a module-level
`StyleSheet.create` (it would stay light in dark). Icons take `c.primaryInk`, `c.muted`, `c.onPrimary`...

### Components (`src/components/ui`, import from `@/components/ui`)

- `Typography` — `variant`: `micro` `small` `caption` `label` `body` `cardTitle` `heading` `section`
  `title` `display` `brand`; `tone`: `default` `muted` `primary` (primaryInk) `mint` `gold` `danger`
  `onPrimary` `onPrimaryMuted` `onGold` `goldOnGreen` (old `onDark`, `accent`, `success` still
  work); `weight` (`regular`…`black`); `center`. Sizes grow in Easy mode.
- `Button` — `title`, `variant` `primary` (green) · `accent` (gold, dark ink) · `secondary` (green
  outline on card) · `ghost` · `danger`; `size` `sm` `md` `lg`; `loading`, `fullWidth`, `left`, `right`.
- `TextField` — `label`, `error`, `hint`, `prefix`, `suffix`; keyboard follows the theme.
- `Screen` — the page colour by default (`background` to override), `scroll`, `padded`, `edges`, `keyboard`.
- `Card` — `tone` `card` · `mint` · `cream` · `deep` (deep green; use `onPrimary` text) · `outline`;
  `onPress` makes it one button.
- `SectionHead` — `title`, `subtitle` (say why the row is there), `action` (default "See all"; " ›"
  is added), `onAction`, `first`.
- `Rail` — a horizontal row: `items`, `min` (default 3: fewer and nothing renders, title included),
  `head` (SectionHead props), `renderItem(item, i)`, `keyOf`, `itemWidth`, `gap`. Most urgent or most
  bought first.
- `Grid` — cards 3 across (2 in Easy mode): `items`, `columns`, `min`, `max`, `head`, `renderItem`,
  `keyOf`; shows whole rows only.
- `EmptyHidden` / `enough(items, min)` — the same "hide when too few" for anything else.
- `Chip` — filter or choice: `label`, `selected`, `onPress`, `menu` (chevron), `removable` (✕).
- `Pill` — rounded label or link: `label`, `tone` `card` · `primary` · `gold` · `onGreen` (on a green
  banner; `selected` turns it white), `icon`, `onPress`.
- `Tag` — "Your regular", "Top rated", "12% OFF", "Combo", "Clear / Check / Unclear": `label`, `tone`
  `mint` · `gold` · `primary` · `cream` · `danger` · `muted`, `corner` (a photo's top-left corner).
- `AiBadge` — the "AI" mark; `report={{ feature, answer, asked, recommendationId }}` adds Report
  (0112). Put Accept / Edit / Reject (or Add / Skip) beside the suggestion yourself.
- `Sheet` — bottom sheet: `visible`, `onClose`, `title`, `subtitle`, `footer` (a button under the
  scrolling part), children.
- `Segmented` — `options [{ value, label }]`, `value`, `onChange`, `accessibilityLabel`, `width`.

Shared pieces already themed: `catalog/ProductCard` (props: `product`, `width` (132) or `fill`,
`localName`, `tag`, `saved` + `onToggleSaved` for the heart, `onAdd`; shows the photo with tag
top-left, heart top-right and the veg mark, size left and ADD right, price with MRP struck, "N% OFF
on MRP", the name, then "10 mins · 4 left" (stock only once a store is chosen)), `ProductRow`,
`AddButton` (`compact` on cards), `SizesAddButton` ("ADD / N options", opens a Sheet), `SizeRows`,
`ProductImage` (`size` or `fill`), `SearchBar` ("Search or ask" with Lens inside and the gold voice
button; `style` to place it), `BrowseControls`, `ShelfRail`, `SimilarItems`, `SectionHeader` (old
name for SectionHead), `home/DeliveryHeader`, `cart/CartBar` (the floating View cart pill),
`cart/BasketSuggestions`, `checkout/*` (`BillSummary` with "You save" and "Your savings on this
order"), `assistant/ReportAi`.

The tabs: Home, Order again (`(tabs)/orders.tsx`: orders and Buy again), Categories, For you
(`(tabs)/for-you.tsx`, a first version for the For you build to replace), Account.

### Easy mode

`easyMode` true: text and touch targets are 1.2 times larger (Typography, Button, TextField, Chip,
Pill, Segmented, ADD and the tab bar do it themselves; use `t.fs()` / `t.touch` in your own styles),
and `Grid` shows one column fewer. Each screen decides which secondary rows to hide (`if (easyMode)`);
keep what the customer came for, drop "discovery" rows.

## 4. Website (apps/web)

- `src/app/globals.css`: the variables (`--page`, `--card`, `--line`, `--ink`, `--muted`,
  `--primary`, `--primary-ink`, `--mint`, `--mint-ink`, `--cream`, `--gold-ink`, `--gold`, `--on-gold`,
  `--danger-ink`, ...) on `:root` and `:root[data-theme="dark"]`, and their Tailwind names: `bg-page`,
  `bg-card`, `border-line`, `divide-line-soft`, `bg-sunken`, `text-ink`, `text-muted`, `bg-primary`,
  `text-primary-ink`, `border-primary-ink`, `bg-primary-dark`, `text-on-primary`,
  `text-on-primary-muted`, `bg-mint`, `text-mint-ink`, `bg-cream`, `text-gold-ink`, `bg-gold`,
  `text-on-gold`, `text-gold-on-green`, `bg-danger`, `text-danger-ink`, `bg-danger-tint`,
  `bg-overlay`, `bg-skeleton`, `bg-veg`, `border-non-veg` (any utility: `bg-`, `text-`, `border-`,
  `ring-`, `divide-`, with `/50` opacity).
- Type: `text-micro` `text-small` `text-caption` `text-label` `text-body` `text-card-title`
  `text-heading` `text-section` `text-title` `text-display` `text-brand` (rem, so Easy mode enlarges
  them). Corners: `rounded-tag` `rounded-btn` `rounded-card` (14) `rounded-box` `rounded-tile`
  `rounded-sheet`. Weights: `font-extrabold` (800) for titles and prices, `font-black` (900) numbers.
- `layout.tsx` runs a tiny script in `<head>` (`lib/appearance.ts`) that sets `data-theme="light|dark"`
  (and `data-easy`) on `<html>` before the first paint from localStorage (`ration.appearance`:
  `light|dark|auto`, Auto = `prefers-color-scheme`), so there is no flash. `<AppearanceSync />`
  (in `providers.tsx`) keeps it in step afterwards.
- `useAppearance()` (`@/stores/appearance`) returns `{ mode, scheme, dark, easyMode, setMode, setEasyMode }`.
  Server and first render say Auto/light; never branch markup on it before mount, use the CSS classes.
- Easy mode on the website: `html[data-easy]` sets the root font size to 120%, so every rem size and
  spacing grows.
- The old class names (`bg-surface`, `border-border`, `bg-primary-tint`, `text-gold-text`, `text-primary`,
  `text-danger`, `border-primary`, ...) are gone from the website (fixes build: every page uses the new
  names, so their aliases and the dark-mode stopgap left `globals.css`). Use only the names above.
  `bg-white` stays white (QR codes).

Components (`@/components/ui`): `Button` (`variant`, `size`, `loading`, `full`), `TextField`, `Card`
(`tone` as in the app), `Spinner`, `Empty`, `Tag` (`label`, `tone`, `corner`: the photo box needs
`relative`), `Pill` (`tone`, `selected`, `href` or `onClick`), `Chip` (`selected`, `onClick`, `menu`,
`removable`; children are the label), `SectionHead` (`title`, `subtitle`, `action`, `href` or
`onAction`, `id`), `Rail` (`items`, `min`, `head`, `render`, `keyOf`, `itemClass` like `w-36`), `Grid`
(3 across on a phone, up to 6 wide), `EmptyHidden` / `enough`, `Segmented` (`options`, `value`,
`onChange`, `label`), `AiBadge` (`report`). Themed already: `catalog/ProductCard` (the same card and
props as the app's, an `<article>`), `ProductGrid` (3 across on a phone), `AddButton`,
`SizesAddButton`, `SizeRows`, `ProductImage` (`size` or `fill`), `SimilarItems`, `BrowseControls`,
`layout/Header` (green, "Search or ask", gold voice button, the 10 min / 2-day / Business switch as one
segmented control), `Footer`, `GetTheApp`, `cart/CartDrawer`, `ai/ReportAi`.

```tsx
<section>
  <Rail items={deals} head={{ title: "Deals today", subtitle: "Real MRP discounts", href: "/deals" }} itemClass="w-36"
    keyOf={(p) => p.id} render={(p) => <ProductCard product={p} tag={{ label: `${discountPercent(p)}% OFF`, tone: "primary" }} />} />
  <div className="mt-6 rounded-tile bg-cream p-4">
    <p className="text-small font-extrabold tracking-wide text-gold-ink">COMBO</p>
    <p className="text-card-title font-extrabold">Breakfast basket</p>
    <p className="text-caption text-muted">2 × Brown Bread 400 g · 1 × Butter 100 g</p>
  </div>
</section>
```

## 5. Console (apps/admin, and Console 2 on it)

Stays light (staff screens) with the same palette and feel: `globals.css` holds the light values with
the same Tailwind names as the website (and the old names), the page is the warm `sunken` ivory, cards
are white with `rounded-box`, Inter. `components/ui.tsx`: `Button`, `Field`, `Select`, `Checkbox`,
`Card` (`title`, `actions`), `Table` (`head`), `Badge` (`value` → the apps' tag look: mint = moving,
cream = waiting on the store, red = needs attention, grey = done), `Spinner`, `AiBadge` (`note`: "a
first read to help you; you decide every line"), `Stat` (`label`, `value`, `sub`, `tone`). The menu
(`components/shell.tsx`) is the white sidebar of the approved mockups, with titled groups, folded on a
long menu so only the page's group is open (console1 build). Build a Console feature once in Console 1;
Console 2 gets it.

**Every Console part, with its props and an example: `docs/console-parts.md`** (page head, tags,
empty states, cards and flat tables in them, tabs, the filters bar, stat rows, "not for your role", and
the Console's own confirm and reason dialogs that replace the browser's `confirm()` / `prompt()`).

Page parts (console-a build, `components/page-head.tsx`): `PageHead` (`crumbs` like "Orders" or
`{ label, href }`, `title`, `sub`, `tags`, `actions`: the mockup's small breadcrumb after "RationMart
Business Console", the heavy title, tags and buttons on the right), `Tag` (`tone` mint · cream · danger ·
grey · primary, for labels that are not an order or ticket status), `EmptyState` (`title`, `hint` saying
what to do, `action`, `compact`) and `LinkButton` (a link in the button look). Orders for family or
someone else: `components/order-receiver.tsx` (`receiverOf`, `ReceiverLine`, `useOrderedBy`).

## 6. Delivery app (apps/rider)

Light only (riders work outdoors). `@/lib/theme` has `useTheme()` and `makeStyles()` with the same
signatures as the customer app (no provider, no dark, no Easy mode), so screens are written the same
way. The old `colors` names in `@/constants/theme` now carry the new light values, so unconverted
screens already wear the palette.

Every screen follows the RiderOther mockup: a dark top bar with the screen's title and, on the
right, the figure that matters there (the order's distance, orders waiting, the tab's balance, the
online switch); white cards on the warm `sunken` page; big buttons (44 at least, 56 to 60 for the
one main step). Every screen is converted (no `colors.` left in `apps/rider/src`). Components
(`@/components/ui`):

- `TopBar` — `eyebrow` (small line), `title`, `sub`, `right`, `onBack`, children (an error box on
  the bar). `primaryDark` with `onPrimary` / `onPrimaryMuted` (the mockup's near-black bar, on the
  palette's measured pair). It draws behind the status bar and turns its icons light, so the screen
  leaves out the "top" safe-area edge (`<Screen padded={false} edges={[]}>`). `TopBarFigure` —
  `value` over `caption` ("2.1 km" / "about 8 min").
- `Card` — white, `line` border, `box` corners, 14 padding; `eyebrow` ("HAND TO"); `tone` `card` ·
  `mint` · `cream` · `gold` (filled, `onGold` text: "For someone else") · `danger` (tint) ·
  `outline` (green border: the step in hand, the door). `Note` (cream box inside a card, "Note:
  Ring the bell") and `Divider`.
- `BottomBar` — the white bar fixed under the scroll for the one next step ("Delivered to Ravi"),
  with the line under it and the phone's bottom inset.
- `Button` — the customer app's variants plus `outline` (grey border, ink: "Open in maps") and size
  `xl` (60, the bottom step). `Typography` — `display` `title` `heading` `body` `label` `caption`
  (a step larger than the customer app's: read on the move) and `eyebrow` (11, heavy, muted), with
  the customer app's tones. `Screen` — the `sunken` page by default.

Text sits directly on the `sunken` page only in `ink`, `muted`, `primaryInk` (measured), and in
`dangerInk`, `mintInk`, `goldInk` (5.8, 4.9 and 4.7 to 1 there: errors and short notes; put longer
coloured text in a card).

## 7. Checklist for a converted screen

- No hex colours, no `colors.`, no colour in a module-level `StyleSheet.create`: `makeStyles` /
  `useTheme` in the apps, the Tailwind names above on the website.
- Text pairs only from "Which text on which surface"; green text is `primaryInk`.
- Looks right in Light and Dark (Account > Settings > Appearance), same layout in both.
- Every row of things uses `Rail` / `Grid` / `EmptyHidden`; nothing empty at the end of the screen.
- Easy mode checked: text grows, nothing clips, secondary rows hidden where the screen decided.
- AI output has `AiBadge` and the person's Accept / Edit / Reject.
- The same feature and look on the website (rule 5).

## 8. The words customers read: two kinds of messages (approved by the owner, 2 Dec 2026)

Every sentence a customer reads (app notifications, in-app cards and banners, the website, later SMS or WhatsApp, and
every phrase in Console > Notifications) is one of two kinds.

**1. Messages we start** (reminders, new stock, season, festival, cooking ideas, offers, an admin's own messages):
indirect and psychologically neutral.
- Talk about the store, the day, the season or the food, never about the person's habits.
- Never: "you usually", "we noticed", "based on your orders", counts of days, "top-up", "running out"; pressure
  ("hurry", "last chance", "only today", "don't miss"); guilt ("we miss you", "you haven't ordered").
- One short sentence, warm, no exclamation marks, no capitals for emphasis.
- Approved examples: "New month, fresh shelves. Monthly essentials are ready to deliver." · "Fresh rice and dals are in
  today." · "Getting ready for the weekend? Your kitchen basics are a tap away." · "Weekend cooking plans? Fresh
  vegetables and basics are in."

**Every place on Home and the website counts as a message we start (owner, 3 Dec 2026, golden rule):** hero cards,
side cards, tiles, row and section titles, chips, banners and search hints. What a customer sees may be chosen from
their own buying, but the words never show it: the choice shows only in which items appear. Never "Running low?",
"Order again", "Your list is ready", "items you need" and the like; instead "Fresh rice and dals are in today.",
"Kitchen basics, a tap away.".

**2. Messages the customer is waiting for** (order updates, delivery, refunds, Notify me, the family cart): clear and
direct; say exactly what happened. Example: "Your order is on the way. Ravi is bringing it."

**Checklist before finishing any screen with customer words:**
- [ ] A message we start talks about the store, the day, the season or the food, not the person.
- [ ] None of the forbidden words above.
- [ ] One short, warm sentence; no exclamation marks; no capitals for emphasis.
- [ ] A message the customer waits for says exactly what happened.

**Where the words live (point 141, 5 Dec 2026):** every word the customer app and the website show is in one list,
`packages/shared/src/words/en.ts` (English only today; Telugu and Hindi later are the same list translated). A screen
shows a line with `word("area.key")`, and a line with a value inside with `word("cart.items", { count })`. A new screen
word goes in the list (`node scripts/words/move.mjs <file>` moves a screen's written words there);
`scripts/words.test.mjs` fails when a screen writes a word itself. The rule above applies to the list's lines.
