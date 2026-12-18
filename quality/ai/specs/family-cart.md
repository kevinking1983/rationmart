# Family cart: acceptance criteria

Written from docs/family-cart.md (decided 28 Nov 2026, built in migration 0122). Existing tests:
supabase/tests/familycart.sql and scripts/family-cart.test.mjs.

- AC-1: Only a logged-in customer can create an invite; the first invite makes the household and the caller becomes the payer.
- AC-2: An invite code is stored only as a hash, works for the number of days set in Settings (default 7), and the payer can stop all invite links.
- AC-3: A person is in one family cart at a time; someone already in another family cart with other people or lines must leave it before joining (ALREADY_IN_HOUSEHOLD).
- AC-4: A family cart holds at most the number of people set in Settings (default 8); one more join is refused (HOUSEHOLD_FULL).
- AC-5: Members add a size with a quantity and a note of up to 140 characters; adding the same size again adds to their own line.
- AC-6: A list holds at most the number of items set in Settings (default 60); one more is refused (LIST_FULL).
- AC-7: Members change or remove only their own lines (NOT_YOURS otherwise); the payer can change any line.
- AC-8: Only the payer can move the list to their cart (PAYER_ONLY); while it is being ordered, members cannot change it (BEING_ORDERED) and see who is ordering.
- AC-9: When the payer's order is really placed (paid, cash on delivery or waiting for the shop, not while an online payment is open), the ordered lines leave the list and members see "Ordered by" the payer; sizes taken out before ordering come back to the list.
- AC-10: Members see each other's first names only, never a phone number, address or full name; nobody outside the family sees the cart.
- AC-11: A member who leaves or is removed takes their lines with them; the payer must hand over paying before leaving unless alone, in which case the family cart ends.
- AC-12: Deleting an account removes the person's place, lines and invite links; a payer's deletion ends the family cart.

Error codes (every code the Family cart functions raise, from supabase/migrations/0122_family_cart.sql):
ALREADY_IN_HOUSEHOLD, BAD_REQUEST, BEING_ORDERED, FORBIDDEN, HOUSEHOLD_FULL, INVITE_EXPIRED, INVITE_NOT_FOUND,
LIST_EMPTY, LIST_FULL, NOT_FOUND, NOT_IN_HOUSEHOLD, NOT_YOURS, PAYER_HAND_OVER, PAYER_ONLY, PRODUCT_NOT_FOUND,
UNAUTHENTICATED
