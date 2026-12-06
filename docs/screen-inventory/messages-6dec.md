# Account > Messages (6 Dec 2026, build messages, 0186, point 150; not drawn: next mockups)

Every message we send a customer (order updates, the business's 7 pm standing-order message, "We're now open",
"It's in" and back in stock, reminders and admin messages) is kept in Account > Messages in the app and on the
website, as a backup to the notification and the SMS. Read from the server each time (the phone keeps nothing). Plain
records, nothing AI. The Console's parts are built once in Console 1, so Console 2 has them.

| Screen | Before | Now |
|---|---|---|
| App › Account (tab) | Settings group: Notifications, … | + first row of the Settings group **Messages** (mail icon), "{count} new" when some are not opened; opens Account › Messages |
| App › Account › Messages `/account/messages` | | new: "Kept for {days} days"; the list, newest first: a dot on the ones not opened, the kind (Order update, Standing order, Product, Delivery area, From RationMart, Message), the time (10:42 am / Yesterday / 4 Dec), the title and the text; a tap notes it opened and opens the order, the product, Standing orders, Home or what a reminder names; **Show older messages**; pull to refresh; "No messages yet" / "Couldn't load your messages" **Try again** |
| Website › Account `/account` | | + row **Messages** ("{count} new") before Easy mode |
| Website › Account › Messages `/account/messages` | | new: as the app (**Back** to Account, a click opens what the message is about, **Show older messages**) |
| Console › Notifications `/notifications` | tabs Overview, … | + tab **Messages in Account** (also `?view=not_reached`, from Needs you today): **From**, **To**, **Store ▾**; figures Didn't reach the phone, Messages, Push reached a phone, SMS sent; card **By kind**; card **Didn't reach the phone** (When, Customer, Message with **#order** link, Why, Store; the newest 100) and a note with **Settings** |
| Console › Settings › Customers | | + card **Messages in Account** (`#messages-in-account`): Kept for N days, **Change** → **Kept for (days)** (30–365) **Save** / **Cancel**, link to the Notifications tab, the setting's changes |
| Console › Morning page, Needs you today | | + Customers line "messages that didn't reach customers' phones (no push, no SMS)" (last 24 hours), **Open Messages in Account ›** |

Totals: 2 new pages (app, website), 2 new Account rows, 1 new Console tab, 1 new Settings card, 1 new Needs you today
line; 0 new menu links (the tab is on an existing page).
