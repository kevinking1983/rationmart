# Orders for family or someone else

Built 28 Nov 2026 (forothers build, migration 0120). Mockup screens 6 "Who is this order for?" and
11 "Rider delivering to someone else". No SMS anywhere: links are shared through WhatsApp or any app
with the phone's own share menu (React Native's `Share`), and the receiver opens them in the
RationMart app, logged in. Everything here is a fixed rule the team sets in Console > Settings >
Order for someone else; nothing is AI.

The data, the API (`packages/api/src/forOthers.ts`, `createForOthersApi`), the links and the
delivery app are done. The customer screens (checkout sheet, share button, the receiver's tracking
and location screens) are wave 2's; this page is their guide.

## Who an address and an order are for

- `addresses.kind`: `mine` (default), `family` or `someone_else`; `for_name` names a family address
  ("Amma & Nanna"). Someone else's address needs `recipient_name` and `recipient_phone` (the rider
  calls them); a family address needs `for_name` or `recipient_name`.
- `addresses.saved = false`: a one-time address for someone else ("Save Ravi for next time" off).
  It is never listed (`addressesApi.list` leaves it out) and leaves the address book as soon as an
  order is placed with it; the order keeps it in `address_snapshot`. Create a fresh one for each
  try at placing the order (keep the typed details in the checkout, not the address id).
- `orders.for_whom` (`me`, `family`, `someone_else`) follows the address's kind when the order is
  saved, by every way of placing an order. Nothing to send to `place-order`.
- `forOthers.familyAddresses()`: Account > "For your family" and checkout's "My family".

## Checkout: "Who is this order for?"

1. Me, My family or Someone else (`FOR_WHOM_CHOICES`). For someone else: the receiver's name and
   phone (typed; "From contacts" comes with the next Play Store version), where to deliver, a note
   for the delivery partner (the order's `customer_note`), "Save <name> for next time" (`saved`).
2. When the customer picks a new point (not a saved address), call
   `forOthers.addressIsNew(lat, lng)`. True: ask "This isn't one of your saved addresses. Is this
   order for someone else?" with "Yes, add who receives it" / "No, it's for me". It is false while
   the customer has no saved address of their own (we never ask without a reason).
3. Where to deliver: "Search or pin on map" (the usual picker), or "Ask <first name> for their
   location":
   - `forOthers.locationRequest.create(receiverName)` gives `{ token, expires_at }`.
   - Share `locationRequestMessage(locationRequestUrl(siteUrl, token), receiverName)` with `Share`.
   - Poll `forOthers.locationRequest.mine(token)` (react-query `refetchInterval` of about 5 s while
     the sheet is open and the status is `waiting`). `answered` brings `lat, lng, line1, landmark,
     area, city, state, pincode` and `phone` when the receiver shared it; `expired` or `cancelled`
     offer "Ask again". `locationRequest.cancel(token)` when the customer changes their mind.
   - Then create the address (`addressesApi.create`) with `kind: "someone_else"`, `saved` from the
     toggle, `location_request_id` set to the request's `id` (the rider then sees "location shared
     by <name>"), and the receiver's phone (shared or typed). Check the point is served
     (`find_serving_location`) as for any address.
4. Place the order as usual. The links work for the hours set in Settings (24 by default).

## Sharing an order

- On the customer's order page: `forOthers.share.create(orderId)` gives a new token each time
  (0127: only a hash is stored, so a link cannot be read back; earlier links keep working, at most
  10 at once); share `orderShareMessage(orderShareUrl(siteUrl, token), receiverName)`.
  `share.mine(orderId)` says whether sharing is on (no token); `share.stop(orderId)` turns every
  link off at once. Location request links are stored as a hash too; the requester keeps the token
  it was given. Old location answers are deleted by the nightly housekeeping, two days after expiry.
- The receiver's screen `/track/<token>` in the app: `forOthers.share.view(token)` returns only the
  status timeline, the promise (or the 2-day slot), the store's name, the rider's first name, the
  item count, the city and pincode, and the first names of the sender and receiver. No prices, no
  phone numbers, no street. `is_mine` means the customer opened their own link: open their order.
- Errors (`describeForOthersError`): not logged in, `SHARE_OFF`, `SHARE_EXPIRED` (a set time after
  delivery or cancelling), `SHARE_NOT_FOUND`.
- The live map on the link (livemap, 0140): `tracking.sharedTrack(token)` (`share_track`, open with or
  without a login) gives the status and its times, the store, the delivery point while the order is on
  its way, the rider's position only from pickup to delivery and "N stops before yours"; never names,
  phones or prices. The app's `/track/<token>` shows the same live map as the customer's order page; the
  website's `/track/<token>` shows the map and the status to anyone with the link (checked on the server
  first), until delivery ("Delivered"), with the "Open in the RationMart app" buttons under it. The time
  comes from `tracking.eta({ token })` (the delivery-eta function).

## The receiver's location screen

`/where/<token>` in the app: `forOthers.locationRequest.view(token)` gives `from_first_name` for
"<first name> wants to send you something. Where should it go?", and the status. The receiver picks
the point (GPS or pin, the app's own picker and `maps.reverseGeocode` for the area, city, state and
pincode), types the house and a landmark, and may tick "Share my phone number with <first name> for
this delivery"; then `locationRequest.answer(token, { lat, lng, line1, landmark, sharePhone, area,
city, state, pincode })`. They may change it while the link works. The requester cannot answer
their own link (`is_mine`), and once one person has answered nobody else can.

## Links

- `https://rationmart.in/track/<token>` and `/where/<token>` (tokens are 32 hex characters).
  `appPathFor` maps them to the app's `/track/<token>` and `/where/<token>` (wave 2 adds those
  screens under `apps/mobile/src/app/track/[token].tsx` and `where/[token].tsx`).
- Android opens these https links in the app once the next app build carries the new intent
  filters (`apps/mobile/app.config.js`). Until then, and on phones without the app, the website's
  page shows the live map and status (livemap) with a button using the app's own scheme
  (`ration://track/<token>`, works on today's builds) and the download link.

## The delivery app

For `for_whom` family or someone else, the order screen shows the gold "For someone else" banner
("Hand it to <receiver>, not the person who ordered"), "Hand to <receiver>" with Call <receiver>
as the main button, and "Ordered by <first name>" with a smaller Call marked "only if <receiver>
doesn't pick up" (`rider_order_contacts`; the orderer only for these orders). Numbers are given only
while the delivery is open; once delivered the order leaves the rider's app. Calls at the door are
logged as before; a call to the person who ordered carries the note "Called the person who ordered".
