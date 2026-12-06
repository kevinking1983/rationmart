# Where customers came from and one welcome offer per home (6 Dec 2026, sources build, sunproj 0190)

What the sources build added (next-level review points 151 and 152), taken from the code. Not drawn on any board yet,
so it goes into the next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it (the report with
its real-figures filter). Fixed rules and plain figures: nothing here is AI. Business (B2B) orders are kept apart.

| Screen | Before | Now |
|---|---|---|
| Website › **/from/‹label›** (new, no login) | – | No page of its own: keeps the link's label in the tab (session storage, no cookie) and opens Home at once. Not for search engines |
| Website › **/from/‹label›/qr** (new) | – | The link's QR code as a picture (SVG) the Console shows and an admin saves to print |
| App › **/from/‹label›** (new; opened by the link once the next store build is out) | – | No screen of its own: keeps the label in memory and opens Home |
| Website › Account › **Order** (after placing) and App › **Order** (after placing) | Order placed box | Under it, on the account's first order only: card **How did you hear about us?** "One tap, if you like. You can skip it." with buttons **Friend**, **Poster**, **WhatsApp**, **Google**, **Other** and **Skip**; after a tap "Thank you." (nothing after Skip). Asked once |
| Website and App › **Checkout** (only while One welcome offer per home is On) | – | A refused welcome coupon reads "This welcome offer was already used at this address." (the order can go without it) |
| Console › Reports › **Where customers came from** (`/reports/sources`, new, admins) | – | Head (sub: how the source is chosen). Card **Links for posters, leaflets and messages**: **+ New link** (form: Label (in the link), Title, Kind ▾ Poster / Leaflet / Message / Other, **Save**, **Cancel**, the link it will be); a red note with a link to Company when the website's address is not set; table Link (title, the full link, made when and by whom), Kind, Customers, Waiting, QR code (picture; a link to open or save it), **Copy link**, **Edit**, **Archive** / **Bring back**; **Show archived links (n)** / **Hide archived links**; the definitions. Card **New customers by source**: **Weeks ▾** (last 4, 8, 12, 26), Console 2's filter; table Source (a link's title and label, A friend's invite, A coupon, Play Store, Don't know), one column per week, New customers, First order (on average), Came back (30 days) with %, Too early to tell, an "All" row; the definitions and accounts waiting; **Coupons** table Coupon, Used, Customers, New customers, Discount given, Came back (30 days) with a link to Coupons; **"How did you hear about us?"** table Answer (incl. Skipped, Not answered), New customers, % |
| Console › Settings › Customers › **One welcome offer per home** (new card, admins) | – | What it does; "One welcome offer per home is **Off**" and last changed by whom; **Switch On** / **Switch Off** (each asks first); "The same spot: within 30 m" **Change** (field, **Save**, **Cancel**); a link to Coupons; Last changes (log label "One welcome offer per home (the switch, the same spot within)"). Also listed in Built, waiting for you (ready features) |
| Console › **Coupons** | Coupons table | Below it, card **Welcome offers refused at the same home** (once the switch was ever On): On/Off with a link to Settings; table When, Customer (link), Offer (coupon code or Referral reward to whom, order link), Why (with the other account's link), Home, **Allow** (asks Why, logged under the admin) or Allowed (by whom, when, why) |
| Menus | – | Reports › **Where customers came from** (after Usage and returning customers) |

Inventory: Reports › Where customers came from 10 buttons (+ New link, Save, Cancel, Copy link, Edit, Archive / Bring
back, Show archived links) · 4 inputs (Label, Title, Kind, Weeks) · links to Company, Coupons and each QR code · 1
Console 2 filter; the Settings card 4 buttons · 1 input · 1 link; Coupons' refusals card 1 button per row · customer,
order and Settings links; the order pages' question 6 buttons.
