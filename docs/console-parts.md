# Console parts

The pieces every Console page is built from (Console 1, and Console 2 on top of it). They draw the
approved mockups (`Console*.dc.html`, the group a/b/c page mockups): white cards on the warm `sunken`
page, green primary, the apps' tag look. Use these; do not make a second set. Colours, type and corners
are in `docs/design-system.md` (section 5). Console 2's extension gets every part from
`@ration/console-host` (`apps/admin/src/extension/host.ts`).

## The shell (`components/shell.tsx`)

- White left menu (`bg-card`), the trademark coin at 32 px, "RationMart / Business Console · Admin".
- Groups have titles (`NavGroup.title`; the admin's first group is "Main"). A menu with more than 30 links
  (the admin's, Console 2's owner menu) is **folded**: only the group of the page shown is open, every
  other group is one line of its links (each still one click); a folded group's title opens it. In
  Console 2 its own groups (Owner, Books) always stay open, as the Owner mockups draw them. Staff,
  support, partner and Books menus are short and stay open.
- The current link is the longest one that matches the address (`/orders/RT…` lights up Orders,
  `/orders/history` lights up All orders).
- Every role keeps its links. Add a page by adding `[href, label]` to the right group (and to
  `STAFF_PATHS` if store staff open it). Console 2 adds groups through `extensionNav` (before Admin).
- The Shell holds the `DialogProvider` (below), so `useDialog()` works on every page.

## Page parts (`components/page-head.tsx`)

| Part | Props | Use |
|---|---|---|
| `PageHead` | `crumbs` (`"Orders"` or `{ label, href }`), `title`, `sub`, `tags`, `actions` | Top of every page: "RationMart Business Console › crumbs", heavy title, sub line; tags and buttons (or filters) on the right. |
| `Tag` | `tone` mint · cream · danger · grey · primary, `title` | A small label that is not an order or ticket status ("Received 4 min ago"). For statuses use `Badge`. |
| `EmptyState` | `title`, `hint` (what to do), `action`, `compact` | Nothing to show: say so warmly. Never leave a blank box or an empty table. |
| `LinkButton` | `href`, `variant` primary · secondary, `size` sm · md | A link that looks like a button ("All orders: search and export", "Pack"). |
| `Tabs` | `tabs [{ value, label, count? }]`, `value`, `onChange`, `label` (for screen readers) | The mockups' tab strip (white bar, chosen tab filled green): "New and open · Waiting for customer", "Pending (2) · Decided". |
| `Toolbar` | `children` (labelled fields), `right`, `card` | A filters bar: fields side by side, wrapping; `right` pushed to the right; `card` puts it in a white box. Fits in `PageHead` `actions` too (Failed deliveries). |
| `StatGrid` | `cols` 2–6 | A row of `Stat`s: 2 across on a phone, `cols` on a wide window. |
| `NotForRole` | `title`, `who` (default "admins"), `crumbs` | A page this role does not use but can reach by typing its address (store staff on Check items log): a kind note and a button back to their home. Use it instead of "Only admins…" text. |

```tsx
if (!adminUser) return <NotForRole crumbs={[{ label: "Orders", href: "/orders" }]} title="Check items log" />;
return (
  <div className="space-y-4">
    <PageHead crumbs={["Support"]} title="Support inbox" actions={<LinkButton href="/support/new" variant="secondary">Log a call or message</LinkButton>} />
    <Toolbar right={<Checkbox label="Mine only" checked={mine} onChange={(e) => setMine(e.target.checked)} />}>
      <Tabs label="Tickets" value={tab} onChange={setTab} tabs={[{ value: "open", label: "New and open" }, { value: "resolved", label: "Resolved" }]} />
    </Toolbar>
    <StatGrid cols={3}><Stat label="Open dues" value={formatInr(owed)} sub="3 customers" tone="cream" /></StatGrid>
    {rows.length ? <Card><Table head={["Ticket", "From"]}>{…}</Table></Card> : <EmptyState title="No new or open tickets" hint="New ones appear here automatically." />}
  </div>
);
```

## Building blocks (`components/ui.tsx`)

| Part | Props | Notes |
|---|---|---|
| `Card` | `title`, `sub`, `actions`, `tone` card · mint · cream · danger · outline, `flush`, `id`, `className` | White box, title row (title left, actions right). `tone`: mint good news, cream waiting, danger needs you now, outline the thing in hand. The title is an `h2` inside a `section` (the browser tests find cards that way). |
| `Table` | `head` (column names), `className` | Rows go in as `<tr>`. **Inside a `Card` it sits flat** (no second box), as the mockups draw tables; on its own it has its own white box. |
| `Stat` | `label`, `value`, `sub`, `tone` card · mint · cream · danger | A number tile. danger turns the number red. |
| `Badge` | `value` (an order, ticket or approval status), `label` | The status tag colours (mint moving, cream waiting on the store, red needs attention, grey done). |
| `Button` | `variant` primary · accent · secondary · ghost · danger, `size` sm · md, `loading` | |
| `Field`, `Select`, `Checkbox` | `label`, `error` | Labelled inputs; a `Select`'s name is its label. |
| `AiBadge` | `note` | The "AI" mark. Every AI suggestion carries it, with Accept / Edit / Reject beside it (company rule). `components/ai.tsx` `AiSuggestion` is the dashed cream frame for a whole suggestion; its `note` replaces "Check it before you use it…" where the frame only informs ("Information only: nothing happens from it.", Forecast and Alerts). |
| `SettingChanges` | `setting`, `className` | (`components/setting-changes.tsx`) The footer of every settings card: a line, the "Last changes" toggle and "All changes to this setting ›" beside it. |
| `Spinner`, `rupees`, `toPaise`, `fmtTime`, `fmtDate` | | India time. |

## Dialogs (`components/dialog.tsx`)

The browser's `confirm()` and `prompt()` are replaced by the Console's own dialog (the mockups draw it
in the page). `const ask = useDialog()` in a component, then:

```tsx
// A yes/no question. danger: the go-ahead button is red and the step-back reads "Keep it".
if (await ask.confirm({ title: `Cancel order #${n}?`, body: "A prepaid order is refunded to the customer.", confirmLabel: "Cancel order", danger: true })) cancel.mutate();

// A reason: OK stays off until something is typed (optional: true allows empty). null = they stepped back.
const note = await ask.prompt({ title: `Why waive ${formatInr(owed)}?`, label: "Reason", confirmLabel: "Waive" });
if (note) settle.mutate({ id, note });
```

Options: `title`, `body`, `confirmLabel`, `cancelLabel`, `danger`; prompt also `label`, `placeholder`,
`initial`, `optional`, `multiline`, `maxLength`, `inputType` ("number"). Escape or a click outside steps
back. Ask before `mutate` (not inside `mutationFn`), so nothing is sent without the answer.
`ConfirmDialog` and `PromptDialog` are also exported for a page that keeps the open state itself.

## Layout habits from the mockups

- Value first: numbers (`StatGrid`) at the top, then what needs a person, then the lists.
- Two columns on a wide window (`grid items-start gap-4 lg:grid-cols-…`); the most-used controls at the
  top of the right column (the order page's Actions, the ticket's controls).
- Never empty: a section with nothing to show hides itself (title included), or shows one `EmptyState`.
- Links in text and tables: `font-bold text-primary-ink`.

## Pricing and margins: "Use this value" (pricing build, 0141)

Every value that shapes the margin lives in Console > Pricing and margins (`/pricing`, admins only):
`pricing_keys` (what each value is) and `pricing_values` (city-wide, or a store's override), read with
`core.pricing_value(key, store_id)` in SQL (rider pay comes from `rider_pay_rates`, the very values of
Riders > Delivery rules). Keys are typed in `packages/api/src/pricing.ts` (`PricingKey`).

A page that tries values (the What-if page) changes real ones only after the admin says yes, in one of
two ways:

```tsx
import { pricingProposalHref } from "@ration/api";
import { pricing } from "@/lib/api";

// 1. Send the admin to Pricing and margins with the values to look at: its What-if banner shows
//    "now → new" and "Use these values…" opens the confirmation box there.
<LinkButton href={pricingProposalHref([{ key: "ten_min.free_delivery_from", value: 39900 }])}>Use this value…</LinkButton>

// 2. Or ask here with the Console's own box, then set them (money in paise, % and counts as numbers).
if (await ask.confirm({ title: "Change this value for real customers?", confirmLabel: "Yes, change them", cancelLabel: "Go back" })) {
  await pricing.useThisValue({ values: [{ key: "ten_min.free_delivery_from", value: 39900, storeId: null }], confirmed: true });
}
```

`useThisValue` refuses without `confirmed: true`; each value is set through `admin_set_pricing_value`
(the same function the page's Save uses) under the admin, logged in the settings log as "from: What-if
page", and keeps its "to review" mark until the owner reviews it.

## The morning page, the store scorecard and What-if (reports build, 0142)

- **Morning page** (`/morning`, `app/morning/page.tsx`): admins land on it (`homeFor`, the shell's view
  switch); the Dashboard is one click below. One call: `reportsNext.morning(day, storeId)`
  (`admin_morning`); Console 2's real figures through `source.load("morning", { storeId })`. The words for
  each number, its comparison, its level and its line on where and when come from `packages/api`
  `reportsNext.ts` (`formatMorningValue`, `morningCompare`, `morningLevelLine`, `morningWhyLine`,
  `morningNeedLine`), so another page can show the same number the same way.
- **Store scorecard** (`/reports/scorecard`): `reportsNext.scorecard(weeks, storeId)`; colours as
  `scorecardStatus(target, value)` (the database answers the same per value).
- **What-if** (`/reports/what-if`): "Use this value…" is way 2 above (the Console's confirmation box, then
  `pricing.useThisValue`), followed by `reportsNext.whatIf.markUsed(runId)`, which accepts the run's AI
  recommendation under the admin. `whatIfProposal(change, today)` gives the values that differ from today.
  whatif build (0177): the morning prices, the carry-bag price and the 2-day van minimum are tried too, for
  information only (`whatIfProposal` never returns them). "How sure" per assumption: `sureUnit`, `readSure`,
  `describeSure` and `reportsNext.whatIf.setSure` (`admin_whatif_set_sure`); a run's `results.drivers` is "What
  moves this answer most", already ranked by the model (`supabase/functions/what-if/model.ts`).
- **Settings › Reports**: `MorningLevelsCard` and `ScorecardTargetsCard` (`components/report-levels.tsx`),
  anchors `#morning-levels` and `#scorecard-targets`.
