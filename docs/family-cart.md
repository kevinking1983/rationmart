# Family cart

Everyone at home adds to one list; one person (the payer) checks it and pays. Decided 28 Nov 2026
("Family cart: members add with notes, one person approves and pays, live updates"); mockup screen 8.
Built in migration 0122 (data and API); the app and website screens come in wave 2.

## How it works

1. **Start and invite.** The payer taps "Invite family". `create_household_invite()` makes the
   household the first time (the caller is the payer) and returns a code. The app builds the link
   with `familyInviteLink(siteUrl, code)` (`https://rationmart.in/family/join?code=...`) and shares it
   with `familyInviteMessage` through the phone's share sheet (WhatsApp or any app; no SMS). Each tap
   makes a new link; links work for the days set in Settings, and the payer can stop them all.
   Only a hash of the code is stored.
2. **Join.** The person opens the link and logs in. `household_invite_preview(code)` says who asked
   ("Lakshmi") and whether it works; `join_household(code)` joins. A person is in one family cart at
   a time. Someone alone in an empty family cart of their own moves over; anyone else leaves theirs
   first.
3. **The list.** Members add a size with a quantity and a note (up to 140 characters). Adding the
   same size again adds to their own line. Members change or take off their own lines; the payer
   changes any line.
4. **Order.** Only the payer taps "Move to my cart" (`family_cart_to_cart()`): the lines go to the
   payer's cart (the cart lives on the device, so the lines come back by size and the app adds them;
   `familyCartQuantities` keeps each size at most 50). Members see "Lakshmi is ordering these".
   When the payer's order is really placed (paid, cash on delivery, or waiting for the shop; not
   while an online payment is still open), members see "Ordered by Lakshmi" and those lines leave
   the list. Sizes the payer took out of the cart before ordering come back to the list, so nothing
   a member asked for disappears unseen. The payer can also put everything back
   (`family_cart_put_back()`). A cancelled order shows as cancelled.
5. **Leave.** Members leave or are removed by the payer; their lines go with them. The payer hands
   "checks and pays" to someone (`set_household_payer`) before leaving, unless alone (then the
   family cart ends).

## The app's screens (m-account build, wave 2)

- **Account > For your family > Family cart** (`apps/mobile/src/app/family/index.tsx`): not in one
  yet, it says how it works, "Start and invite family" (the share sheet with the link), and a box
  to paste an invite link. In one: the people (first letters, "3 people · you approve"), the
  banner ("Lakshmi is ordering these", "Ordered by Lakshmi"), the list with who added what and
  their notes, priced at the shopper's store; "Add to the list" (search the store, quantity,
  note); a line you may change opens to change it or take it off; the payer's "Move to my cart"
  (toCart, then catalog.byIds at the shopper's store into the phone's cart, each size at most 50
  and never more than the store has; sizes the store cannot sell now stay with the order and come
  back after it, or with "Put them back on the list"); who is in, with the payer's Change (hand
  over "checks and pays", or remove), Invite family, Stop the invite links, Leave or End.
  Live: `familyCart.subscribe` and a fresh read on every change.
- **Joining** (`app/family/join.tsx`): `https://<site>/family/join?code=...` opens the app
  (`appPathFor`; Android app links from the next app build, `ration://family/join?code=` today);
  without a login it asks to log in and comes back; then who invited you and Join.

## Live updates

Supabase realtime, as the order and help screens use it. `household_pings` has one row per family
cart that changes with every change; it holds no names or items, and each person can read only their
own family's row. `familyCart.subscribe(householdId, onChange)` listens; read `family_cart()` again
on each change.

## Privacy

- Members see each other's first names only (never a phone number, address or full name). Lines show
  "Added by Ravi".
- Nobody outside the family sees anything: the tables have no row rules for customers and are read
  only through the functions. Admins see counts only (Settings > Family cart).
- Deleting an account removes the person's place in the family cart, their lines and their invite
  links; a payer's deletion ends the family cart. `my_family_cart_data()` is the family cart part of
  the customer's data export (no data export screen exists yet).

## Settings

Console > Settings > Family cart (logged under the admin): most people in a family (default 8), days
an invite link works (7), most items on a list (60). Fixed settings the team controls, not AI.

## Errors

`describeFamilyCartError` turns the codes (`PAYER_ONLY`, `INVITE_EXPIRED`, `ALREADY_IN_HOUSEHOLD`,
`HOUSEHOLD_FULL`, `LIST_FULL`, `BEING_ORDERED`, `NOT_YOURS`, ...) into plain words.

## Tests

`supabase/tests/familycart.sql` (database) and `scripts/family-cart.test.mjs` (the helpers).
