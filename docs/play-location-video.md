# RationMart Delivery: background location for Google Play

Google Play asks every app that uses location in the background for a declaration in Play Console
(App content > Sensitive permissions > Location permissions) and a short video that shows the feature.
This page has the text for the declaration and a 30-second script for the video.

## The one declared feature

**Live delivery tracking.** While a delivery partner is online, the app shares their location, also
when the app is closed or the phone is locked, so that:

- the customer and the store see where the order is while the partner carries it;
- orders near the partner reach them;
- Arrived and Delivered are checked at the customer's door.

It runs only while the partner is online, shows a notification the whole time ("Live delivery
tracking: sharing your location while you are online"), and stops when they go offline or log out.

### Text for the declaration form

- **Feature:** Live delivery tracking.
- **Why background location:** Delivery partners carry the phone in a pocket or on a bike mount
  with the screen locked. Customers follow their order on a live map, the store sees where its
  orders are, and nearby orders are offered to the nearest online partner; all of this needs the
  partner's location while the app is closed. It runs only while the partner is online, with a
  notification showing, and stops when they go offline.
- **Who uses the app:** RationMart's own delivery partners (employees). Customers use the separate
  RationMart app, which never uses location in the background.

## Before the permission (what the reviewer sees)

1. Home > **Go online** (or the online switch) opens the notice **"Live delivery tracking uses your location"**, with the
   line **"Location is used even when the app is closed."** and the uses listed. Nothing is asked
   before **Agree and continue** ("Not now" asks nothing and keeps the partner offline).
2. Android asks for location **while using the app**.
3. A note: **"Location is used even when the app is closed"**, then **Continue** opens Android's
   **"Allow all the time"** step.

## The 30-second video script

Record the screen on a real Android phone with a test delivery partner (the reviewer login), the
production app build, and a test order waiting at the store. No customer's real name or number
should be on screen.

| Time | On screen | Say (or caption) |
| --- | --- | --- |
| 0-4 s | Open RationMart Delivery, the Home tab, offline. | "This is RationMart Delivery, the app for our delivery partners." |
| 4-10 s | Tap **Go online**. The notice opens; hold on the line "Location is used even when the app is closed." | "Before anything is asked, the app explains that live delivery tracking uses location even when the app is closed." |
| 10-14 s | Tap **Agree and continue**. Android's popup: choose **While using the app**. | "The partner agrees, then allows location." |
| 14-18 s | The note "Location is used even when the app is closed": tap **Continue**, then **Allow all the time** in Android's settings and come back. | "For tracking with the phone locked, they choose Allow all the time." |
| 18-24 s | Online, the waiting order: accept it and tap **Picked up from store**. Pull down the notification shade: "Live delivery tracking: sharing your location while you are online." | "While they carry an order, the customer sees them on a live map. The notification shows the whole time." |
| 24-28 s | Lock the phone, then show the customer app's order page (second phone or a split screen) with the partner moving on the map. | "With the app closed and the phone locked, tracking continues." |
| 28-30 s | (Cut) After the test order is delivered, switch **You are online** off; the notification goes. | "Going offline stops it at once." |

Upload the video unlisted to YouTube and paste the link in the declaration form.

## Checks before submitting

- The production build (no "Test build" lines) and the reviewer login work (Play Console > App
  access).
- The privacy notice for delivery partners (Account > Privacy notice for delivery partners) and the
  website's privacy policy mention live delivery tracking in the background.
- The customer app declares no background location.
