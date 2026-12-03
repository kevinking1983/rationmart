# Inventory, 3 Dec 2026: the first monthly list, the floor and lift, the Console menu (mock32a)

Drawn on the boards of this set (first board: `WhatChanged-Household.dc.html`; then `FirstList-App`, `FirstList-AppDark`,
`FirstList-Web`, `Address-App`, `Address-Web`, `Console-Menu`). No earlier board drew these screens, so the controls
before the change are taken from the code. **Bold** = a control (button, link, field, tab). Light and dark are the same
screen.

## 1. A first monthly list in one minute (customer app and website)

| Screen | Where | Controls |
|---|---|---|
| Home side card | Home, place 3, a customer with no orders yet (already on the Home boards, `home-3dec.md`) | **Start a list** |
| The questions (new) | App: its own screen before Account › Your monthly list; website: `/account/plan` while no list is saved | **Back** (app); people at home **1 · 2 · 3 · 4 · 5 · 6+** (6+ asks the number, up to 20); **Rice / Wheat / Both**; **Veg / Egg / Non-veg**; **Monthly budget (₹)** (optional); **Make my list** |
| Your monthly list (existing, `account/plan`) | Account › Your monthly list | Top box, now “YOUR ANSWERS” (was app “YOUR BUDGET”, website “Budget and people”): **Monthly budget (₹)** (now optional), **People** / **People at home**, new **Mostly** chips (Rice, Wheat, Both), new **Food at home** chips (Veg, Egg, Non-veg), **Suggest my month / Suggest again**; the “This list is for … delivery” box with **Switch to …** (kept for a saved list of another section); each line **−** and **+**; **Add all to the 2-day cart** (was **Add all to cart**; now moves to 2-day); **Save this list** |
| The 2-day cart | Cart (unchanged) | A line: “14 items from your monthly list are in your 2-day cart.” |

Before → now (nothing removed): every control of the monthly list screen stays; two chip groups are added, the budget
becomes optional, and the add button is renamed and switches to 2-day.

## 2. Heavy items to the door: the floor and the lift

| Form | Controls before (from the code) | Added |
|---|---|---|
| App · Save address / Edit address (`apps/mobile/src/app/location/form.tsx`) | **Back**, **House / Flat / Building**, **Area / Street**, **Landmark (optional)**, **City**, **Pincode**, Who is this address for? **Me / My family / Someone else**, **Who lives here** (family), **Receiver name** / **Who receives it**, **Receiver phone** / **Their mobile number**, Save as **Home / Work / Other**, **Make this my default address**, **Save and deliver here** / **Save changes** / **Save and deliver to them**, **Delete address** (edit) | **Floor** (a list: Ground, 1st … 30th; required for a new address) and **Lift in the building?** **Yes / No** (hidden for Ground), after House / Flat / Building |
| Website · the location box, step Save address (`apps/web/src/components/location/LocationModal.tsx`) | **✕**, **Who lives here** (family), **House / Flat / Building**, **Landmark (optional)**, **Receiver name** / **Who takes the order**, **Receiver phone** (+91), **Home / Work / Other**, **Save and deliver here** / **Save their address** / **Save and deliver to them** | **Floor**, **Lift in the building?** |
| Website · Account › Addresses (`SavedAddresses.tsx`) | **Add address**, **+ Add family**, per address **Edit**, **Delete** (then **Keep** / **Delete**); the edit form: **Who lives here** (family), **House / Flat / Building**, **Area / Street**, **Landmark (optional)**, **City**, **Pincode**, **Receiver name**, **Receiver phone**, Save as, **Save changes**, **Cancel** | **Floor**, **Lift in the building?**; the address line shows “3rd floor, no lift” |
| Delivery app · order card | Drawn by the business set (mock32b) on `Rider-Order` | “3rd floor, no lift, 32 kg” |

## 3. The Console's left menu (every Console page; Console 1 and Console 2)

Shell (`apps/admin/src/components/shell.tsx`, `SideNav`). Before: a folded group was its title (**MAIN ▸**, a button)
and one run-on line of all its links. Now: a folded group is its title and **Show N ›** (Main 37, Ops 8, Buying 5,
Reports 14, Admin 9, Support 4); a tap on it (or on the title) opens the links as a list with **Show less**; the
page's group is always open with its link highlighted; an opened group stays open until closed, remembered in that
browser; the waiting badge stays on a folded group's title; Console 2's **Owner** (8) and **Books** (8) stay open.
Short menus (store staff, support, shop partners) never fold. No link removed. Board: `Console-Menu.dc.html`.
