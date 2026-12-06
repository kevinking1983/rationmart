# Account > Statements (6 Dec 2026, build statement, 0193, point 154; not drawn: next mockups)

A monthly statement for each business, built on the GST tax invoice (0155): pick a month; the statement PDF (every tax
invoice of the month: number, date, seller and GSTIN, taxable value, CGST, SGST, IGST, total, how paid; the totals and
the totals per seller), the same list as a CSV file that opens in Excel, and all the month's invoices in one PDF (the
same generator as the single invoice). The app opens each through a link that works for 5 minutes (nothing is kept on
the phone); the website and the Console hand the file to the browser. On the 1st (from 9 am) "Your <month> statement is
ready" is kept in Account > Messages and sent as a notification. Only the business and RationMart's admins and support
see it. A summary only, nothing AI. The Console's part is built once in Console 1, so Console 2 has it.

| Screen | Before | Now |
|---|---|---|
| App › Account (tab) | Business details, Standing orders | + row **Statements** ("Each month's tax invoices, for your accountant"), shown once the business details are saved; opens Account › Statements |
| App › Account › Statements `/account/statements` | | new: a line on what a statement is; month chips (this month "{month} so far", then each month with invoices, newest first; last month open first); a card with the month, "Tax invoices: N · total ₹X" and **⤓ Statement (PDF)**, **⤓ List for Excel (CSV)**, **⤓ All the month's invoices (one PDF)** (each opens in the phone's browser); "No tax invoices in {month}."; the orders delivered without an invoice (shop without a GSTIN); "Only your business and RationMart's team can see these statements."; pull to refresh |
| App › Account › Messages | kinds … | + kind **Statement**; a tap (and the notification's tap) opens Account › Statements |
| Website › Account `/account` | | + row **Statements** after Standing orders |
| Website › Account › Statements `/account/statements` | | new: as the app, the three buttons save the file; + the month's invoices (number, date, shop, CGST and SGST or IGST, total) |
| Console › People › a person `/people/[id]` | Profile, Orders, Addresses, Orders list, Tickets, Wallet | + card **Statements** for a business (none for other people): **Month ▾** (with "(so far)" and the number of invoices), **⤓ Statement (PDF)**, **⤓ List for Excel (CSV)**, **⤓ All invoices (one PDF)**; table Invoice (with the **#order** link), Date, Seller and GSTIN, Taxable, CGST, SGST, IGST, Total, How paid, and the Total row; "By seller" line; orders delivered without an invoice (links) |
| Console › Notifications › Messages in Account | By kind | + kind "Monthly statements (business)" |

Totals: 2 new pages (app, website), 2 new Account rows, 1 new Console card on an existing page, 1 new message kind; 0
new menu links (the card is on the person's page, reached from People, orders and reports).
