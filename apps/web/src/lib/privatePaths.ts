/**
 * Pages that are the customer's own or only steps of an order: kept out of search engines
 * (robots.txt asks them not to crawl; the pages also say noindex, next.config headers). The
 * catalogue, the policies and the about and contact pages stay open.
 */
export const PRIVATE_PATHS = [
  "/account",
  "/checkout",
  "/login",
  "/pay",
  "/payment",
  "/assistant",
  "/list",
  "/photo-order",
  "/human-check",
  "/help",
  "/search",
  "/offline",
  "/get-app",
  // forothers build (0120): shared orders and location requests are private links.
  "/track",
  "/where",
  // w-account build (0122): the family cart and its invite links.
  "/family",
  // w-shop build: the customer's own picks.
  "/for-you",
  // morning build (0144): the delivery app's photo at the door (a one-time upload link).
  "/door-photo",
  // sources build (0190): a poster's or leaflet's labelled link (it only keeps the label and opens Home).
  "/from",
];
