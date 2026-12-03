import { companyLineOf, grievanceTextOf, type Company } from "@ration/shared";

/**
 * The delivery app's terms and the privacy notice for RATION's delivery partners (employees).
 * DRAFTS: the owner approves the text and a lawyer checks it before launch (docs/TODO.md); until
 * then every page says "Draft for review". The grievance officer comes from Console 1 > Company.
 */
export interface LegalPage {
  title: string;
  updated: string;
  sections: { heading?: string; body: string[] }[];
}

export const LEGAL_DRAFT_NOTE = "Draft for review: RationMart is checking this text with its lawyer before launch.";

const grievance = (c: Company): string => {
  const g = grievanceTextOf(c);
  return g ? `Grievance officer: ${g}.` : `Grievance officer: to be added. Until then, write to ${c.supportEmail}.`;
};

export const legalPages = (c: Company): Record<"privacy" | "terms", LegalPage> => ({
  privacy: {
    title: "Privacy notice for delivery partners",
    updated: "3 December 2026",
    sections: [
      {
        body: [
          `${companyLineOf(c)}. ${c.legalName} ("${c.brand}", "we") employs you as a delivery partner and runs the ${c.brand} Delivery app. This notice explains what we collect about you, why, who sees it, how long we keep it and your rights under the Digital Personal Data Protection Act, 2023.`,
        ],
      },
      {
        heading: "What we collect",
        body: [
          "Your account: name, mobile number, photo if you add one, and the stores you work for.",
          "Your location while you are online: the precise position (GPS) of your phone, also in the background, when the app is closed or not in use and the phone is locked. Nothing is collected while you are offline or logged out.",
          "Whether your phone reports the position as faked (a mock-location or fake-GPS app).",
          "Your work: orders you are given, accept, decline or take; each step with its time and place (picked up, arrived, delivered, not answering, refused); that you called the customer and when (not what was said); delivery codes entered; problems you report; emergency alerts with your position.",
          "Your pay: deliveries, distance, pay per delivery, tips, bonuses, deductions and payments on your tab.",
          "Ratings customers give your deliveries (you see your average).",
          "Your phone: the notification token, app version, and whether notifications are on.",
          "If you use the microphone for spoken commands: what you say is turned into text on your phone where it can be, only to show the step for you to confirm. We do not keep recordings.",
        ],
      },
      {
        heading: "Why",
        body: [
          "To give you orders near you and alert you to them; to show customers (and the people they share an order's link with) and the store where their order is on a map; to check that Arrived and Delivered happen at the customer's address; to protect you, customers and RationMart from fake positions; to send help when you press Emergency; to work out and pay what you earn; to settle complaints and failed deliveries; and to meet the law (employment, tax and accounts). Most of this is needed for your employment, which the law allows without separate consent; background location is also asked for with your consent before you go online.",
        ],
      },
      {
        heading: "Location in the background",
        body: [
          `When you are online, ${c.brand} Delivery collects your location even when the app is closed or not in use, so that orders near you reach you, customers can follow their delivery on a map and RationMart can check arrivals at the door. While you carry an order on its way, it is sent every 10 seconds. A notification shows while it runs. It stops when you go offline or log out.`,
          "You can refuse background location in your phone's settings. The app then shares your location only while it is open on screen, and you may get fewer orders.",
        ],
      },
      {
        heading: "Who sees it",
        body: [
          "During a delivery, that order's customer sees your location on a map, with your first name and photo, from pickup until the order is delivered. A person the customer shares the order's link with sees the same map (in the app also your first name; never your photo or number). The store's staff, RationMart's support team and admins see your work records. Your pay records are seen by RationMart's admins and accountants.",
          "Companies that run services for us (hosting, maps, notifications, SMS) handle data only on our instructions. We do not sell your data.",
        ],
      },
      {
        heading: "How long we keep it",
        body: [
          "Your live position: only the latest one, replaced as you move. Positions recorded with door steps and emergency alerts: kept with the order.",
          "Orders, door records and pay records: 8 years, as Indian tax and accounts law requires.",
          "Ratings: while you work with RationMart and 1 year after.",
        ],
      },
      {
        heading: "Your rights",
        body: [
          "You can ask to see the data we hold about you, have it corrected or completed, have it erased where the law does not require us to keep it, withdraw a consent you gave (for example background location), and name someone to act for you. Ask your store manager or write to us.",
          grievance(c),
          `If you are not satisfied with our answer, you can complain to the Data Protection Board of India.`,
        ],
      },
      {
        heading: "Changes",
        body: ["When this notice changes, the app shows you the new version before you go online again."],
      },
    ],
  },
  terms: {
    title: "Terms of use for delivery partners",
    updated: "23 November 2026",
    sections: [
      {
        body: [
          `${c.brand} Delivery is for ${c.brand}'s delivery partners, employed by ${c.legalName}. Your employment contract sets your pay and duties; these terms cover using the app, and the contract wins where they differ.`,
        ],
      },
      {
        heading: "Using the app",
        body: [
          "Use the app only for RationMart deliveries, and keep your login to yourself.",
          "Go online only when you are ready to take orders. You cannot go offline or log out while you hold orders: deliver them, or decline the ones not picked up yet.",
          "Accept an order given to you within the time shown, or it goes to the next partner.",
          "Do not use the phone while riding. Use spoken commands or stop safely first.",
        ],
      },
      {
        heading: "At the door",
        body: [
          "Tap Arrived and Delivered only at the customer's address (within the distance RationMart sets). Ask for the delivery code when the app asks for it.",
          "Never use a fake-location app. Door steps taken on a faked position are checked by RationMart, and faking your position is misconduct.",
          "Call the customer from the app so the call is recorded, and wait the time shown before Customer not answering.",
        ],
      },
      {
        heading: "Cash",
        body: ["Collect only what the app shows. Hand in the cash you collect at the store at the end of your shift."],
      },
      {
        heading: "Safety",
        body: ["In an emergency, hold the Emergency button: it calls the emergency number and alerts RationMart with your position."],
      },
      {
        heading: "Law",
        body: [`These terms follow the laws of India. Disputes go to the courts of the city where ${c.legalName} is registered.`, grievance(c)],
      },
    ],
  },
});
