# RATION real-world testing guide

For the soft-launch test with real people on real devices, on the system the owner runs for it
(its own guide comes with it). Nothing is simulated: every order is placed, packed, confirmed,
delivered and supported by a person.

The website and Business Console addresses are the ones the start command prints (with Tailscale
Funnel: `https://<computer>.<tailnet>.ts.net` for the website and the same address with `:8443`
for the console). The owner sends them to testers with their login code.

## Who uses what

| Role | Uses | Device |
|---|---|---|
| `customer` | RATION app (APK) or the website | Android phone or laptop |
| `business` | Same app or website, **B2B** section | Phone or laptop |
| `partner` | Business Console, Partner area | Phone browser or laptop |
| `rider` | RATION Delivery app (APK) | Android phone with GPS and data |
| `staff` | Business Console: Orders, Stock register, Ops (photo orders, cash and UPI) | Laptop or tablet |
| `support` | Business Console: Support (inbox, tickets, new ticket) | Laptop |
| `admin` | Business Console: everything, including Approvals, Stores, Sections | Laptop |

Everyone logs in with their phone number and the 6-digit code the owner gave them privately.

## Before the first session (admin)

1. Stores: the real dark store, godown (with slot windows) and each retailer, at their real
   addresses, with a delivery radius that covers the testers' addresses.
2. Retailer staff linked to each shop. Stock register: opening stock at the dark store and godown.
   Each shop sets its Listing (stock and prices) in the Partner area.
3. Riders: install the delivery app, log in, allow location "all the time" and notifications.
4. Customers: install the app (or use the website), log in, allow notifications, and save their
   real address with house or flat number.

## Scenarios

Run them in order the first day; afterwards mix them freely. Each lists who takes part. Write down
anything wrong (see "Reporting problems").

### A. 10-minute order, pay on delivery (customer, staff, rider)
1. Customer: 10 min section, add 4 to 6 items, checkout, cash on delivery, place.
2. Staff: the order appears in Orders; accept, packing, ready.
3. Rider (online in the app): gets the "new delivery" alert, sees pickup details, picks up, starts
   delivery. Customer watches the rider on the live map.
4. Rider: at the door collects the money and taps **Cash** or **UPI**, then delivered.
- Check: customer got a push for each step; stock went down in the Stock register (sale); the order
  shows under Ops > Cash and UPI for that rider.

### B. 2-day order with a slot (customer, staff, rider as van driver)
1. Customer: 2 day section, add items, choose a delivery slot, place (pay on delivery).
2. Staff: pack and assign the van driver to the order in Orders.
3. Van driver: Route tab shows the stop in its slot; open the whole route in Google Maps, deliver,
   record Cash or UPI.
- Check: the slot on the customer's order page; a full slot cannot be chosen.

### C. B2B order with changes (business customer, partner)
1. Business customer: B2B section, choose the shop, add items above its minimum, enter the business
   name (GSTIN optional), pay on delivery, send to the shop.
2. Partner: the Partner page rings; open the order before the countdown ends. Reduce one item,
   remove another, suggest a substitute, send changes.
3. Business customer: gets "please review your order", sees the changes, accepts.
4. Partner: accepted, packing, ready, then (shop delivers) out for delivery and delivered, recording
   Cash or UPI; or (RATION delivers) a rider picks it up from the shop.
- Also try: the partner rejects an order; the customer declines changes; nobody answers in time
  (the order cancels by itself after the shop's confirm time).

### D. Photo order (customer, staff or partner)
1. Customer: "Order with a photo", photograph a handwritten list, send.
2. Staff (Ops > Photo orders) or the shop (Partner > Photo orders): open the photo, add the items,
   send the bill. A shop may instead enter its total and upload a photo of its own bill.
3. Customer: "Your bill is ready", checks it, accepts. It continues as a normal order.

### E. Complaint, refund and approval (customer, support, admin)
1. After scenario A is delivered, customer: on the order, **Get help** > "An item is missing",
   choose the item, describe it, choose wallet refund, send.
2. Support: the ticket is in the inbox with a response timer. Reply to the customer, add an internal
   note, refund the item (suggested amount) to the wallet.
3. Customer: gets the reply as a push, sees the refund in the ticket and the wallet, rates the help.
4. Support: on another ticket, propose a refund above Rs 500 or tick "Outside policy": it goes to
   Approvals. Admin approves a lower amount or rejects. The agent cannot approve their own.
5. Support: log a ticket for someone who phoned (New ticket), with their phone and order number.
- Check: the same item cannot be refunded twice; complaints about items more than 24 hours after
  delivery are refused in the app (support can still log them).

### F. Once ordered is ordered; staff cancel and refund
1. Customer: an order page shows no Cancel button ("Placed orders cannot be cancelled"); asking the
   assistant to cancel gets a polite no and offers to track the order or report a problem.
2. Customer: cancel the online payment sheet at checkout. The unpaid order is closed and the cart
   stays (the only cancel left to a customer).
3. Staff cancels an order from Orders (admin tools).
- Check: stock is released; anything paid by wallet comes back immediately.

### G. Stock (staff)
1. Record goods received with a supplier bill number and cost, damage, a transfer from the godown to
   the dark store, and a physical count. Check the history and that customers see the new stock.

### H. Invite-only and switching sections off (admin, a non-invited phone)
1. Someone who was not invited cannot log in.
2. Admin: Sections > switch "Taking orders" off for 2 day. Customers see "coming soon" and can tap
   Notify me; the waitlist shows them. Switch it back on.

### I. End of day (staff, riders)
1. Ops > Cash and UPI: each rider's cash and UPI for the day. Record the cash each rider hands over;
   "still due" should reach zero. Check the UPI total against the bank account.

## Reporting problems

For every problem write: who you are (role), device and app or website, the time, the order or
ticket number, what you did, what you expected and what happened, and a screenshot. Collect them in
one shared sheet; the owner passes them on for fixing. Do not report bugs through the in-app Get
help: that is for testing customer support itself.

## What is not in this test yet

- Online payments (Razorpay test mode): pay on delivery only until the test keys are added.
- Real SMS codes: testers use fixed codes; real SMS needs MSG91 and DLT approval.
- iPhone apps: iPhone users use the website.
- The AI support assistant: support is fully human for now.
