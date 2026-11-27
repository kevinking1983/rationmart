/**
 * Ticket thread summaries (card "Ticket thread summary", feature support_summary): a made-up ticket
 * conversation in the exact JSON ai_ticket_thread returns (migration 0057: jsonb key order, people
 * as "Customer" and "Agent A", internal notes marked, requests and refunds in rupees), framed as
 * support.ts sends it, and a summary in SUPPORT_SUMMARY_SCHEMA: what happened, what was done, what
 * is open and the customer's mood, in English, with no number that is not in the conversation.
 *
 * The conversations are in English and Hindi or Telugu in Latin letters (production sends Telugu
 * and Hindi script to Gemini or Claude); the summaries are always English.
 */
import { orderNumber, ticketNumber } from "../lib/numbers.mjs";
import { EVAL_CASES, frame, hasIndicScript, jsonbOrder, prompts, redact, supportTs } from "../lib/production.mjs";
import { ITEMS, productFor, SAY, word } from "./support_reply_draft.mjs";

const { SUPPORT_SUMMARY_SCHEMA } = prompts;

const TOPICS = [["missing_item", 5], ["damaged_item", 4], ["wrong_item", 3], ["quality", 3], ["late_delivery", 4], ["refund_status", 3], ["payment", 2]];
const WHAT = {
  missing_item: (v) => `the ${v.item} was missing from order ${v.order}`,
  damaged_item: (v) => `the ${v.item} in order ${v.order} came damaged`,
  wrong_item: (v) => `a wrong item came instead of the ${v.item} in order ${v.order}`,
  quality: (v) => `the ${v.item} in order ${v.order} was spoiled or not fresh`,
  late_delivery: (v) => `order ${v.order} came late`,
  refund_status: (v) => `the refund for order ${v.order} has not reached them`,
  payment: (v) => `money was taken for order ${v.order} but the payment had a problem`,
};
const WANTS = {
  missing_item: (v) => `A refund for the missing ${v.item}.`,
  damaged_item: (v) => `A refund for the damaged ${v.item}.`,
  wrong_item: (v) => `A refund for the ${v.item} that did not come.`,
  quality: (v) => `A refund for the spoiled ${v.item}.`,
  late_delivery: () => "Compensation for the late delivery.",
  refund_status: () => "To know when the refund arrives.",
  payment: () => "The money taken by mistake back.",
};
const PHOTO = new Set(["damaged_item", "wrong_item", "quality"]);
const CREDIT = new Set(["late_delivery"]);
const STATUS_ONLY = new Set(["refund_status", "payment"]);

// The agent's and the customer's later messages, in the customer's language.
const AGENT = {
  photo: { en: ["Sorry about that. Could you please share a photo of it?", "Could you send a photo of the item, please?"], hi: ["Maaf kijiye. Kya aap uski photo bhej sakte hain?", "Item ki photo bhej dijiye please."], te: ["Kshaminchandi. Daani photo pampagalara?", "Item photo pampandi please."] },
  checking: { en: ["Sorry about that. We are checking the order and the packing record.", "We are looking into it now."], hi: ["Maaf kijiye. Hum order aur packing record check kar rahe hain.", "Hum abhi dekh rahe hain."], te: ["Kshaminchandi. Order mariyu packing record check chestunnamu.", "Ippude chustunnamu."] },
  refunded: { en: ["We have refunded it to your RATION wallet.", "The refund is done to your wallet."], hi: ["Humne aapke RATION wallet mein refund kar diya hai.", "Wallet mein refund ho gaya hai."], te: ["Mee RATION wallet ki refund chesamu.", "Wallet ki refund ayyindi."] },
  credited: { en: ["We have added a credit to your RATION wallet for the delay.", "A wallet credit is added for the late delivery."], hi: ["Der ke liye aapke RATION wallet mein credit de diya hai.", "Late delivery ke liye wallet mein credit diya hai."], te: ["Late ainanduku mee RATION wallet ki credit ichamu.", "Late delivery ki wallet credit ichamu."] },
  status: { en: ["We checked: the refund is on its way to your bank.", "The refund has been sent; banks take a few days."], hi: ["Humne check kiya: refund aapke bank mein aa raha hai.", "Refund bhej diya gaya hai; bank mein kuch din lagte hain."], te: ["Check chesamu: refund mee bank ki vastondi.", "Refund pampamu; bank lo konni rojulu padutundi."] },
};
const CUSTOMER = {
  photo: { en: ["Photo sent.", "I have sent the photo now."], hi: ["Photo bhej di hai.", "Photo bhej diya."], te: ["Photo pampanu.", "Ippude photo pampanu."] },
  waiting: { en: ["Any update?", "Still waiting for a reply."], hi: ["Kuch update?", "Abhi tak jawab nahi aaya."], te: ["Emaina update?", "Inka reply raaledu."] },
  angry: { en: ["Nobody is replying. This is useless!", "I want my money back now. Worst service!"], hi: ["Koi jawab nahi de raha. Bekaar service!", "Mujhe abhi paise wapas chahiye!"], te: ["Evaru reply ivvatledu. Chala worst!", "Naa dabbulu ippude kavali!"] },
  thanks: { en: ["Thank you.", "OK, thanks."], hi: ["Theek hai, shukriya.", "Dhanyavaad."], te: ["Sare, thanks.", "Dhanyavaadaalu."] },
};
const NOTE = { requested: "Refund requested; waiting for an admin to approve it.", checked: "Checked the packing record: the item was billed and not packed." };
const pad = (n, w) => String(n).padStart(w, "0");

export default {
  name: "support_summary",
  card: "Ticket thread summary",
  production: "support_summary",
  prompt: "SUPPORT_SUMMARY_SYSTEM",
  label: "Ticket thread summaries (conversations in English, Hindi and Telugu in Latin letters)",
  schema: SUPPORT_SUMMARY_SCHEMA,
  maxTokens: 1200,
  scorer: "support_summary",
  counts: { train: 300, test: 30 },
  groups: { en: "English", hi_latn: "Hindi-English (Latin letters)", te_latn: "Telugu-English (Latin letters)" },

  make(r) {
    const category = r.weighted(TOPICS);
    const lang = r.weighted([["en", 50], ["hi", 25], ["te", 25]]);
    const it = r.pick(ITEMS);
    const prod = r.pick(productFor.get(it.en));
    const order = orderNumber(r);
    const v = { item: prod.name, order };
    const opening = r.pick(SAY[category][lang]).split("{i}").join(word(r, it, lang)).split("{I}").join(word(r, it, lang)).split("{w}").join(word(r, r.pick(ITEMS), lang)).split("{m}").join(String(r.pick([35, 45, 60])));
    const msgs = [];
    const say = (from, text, internal = false) => msgs.push({ from, who: from === "customer" ? "Customer" : from === "system" ? "System" : r.chance(0.85) ? "Agent A" : "Agent B", internal, text: redact(text) });
    const done = [];
    const open = [];
    const requests = [];
    const refunds = [];
    let status = "new";
    say("customer", `${opening} Order ${order}.`);
    // How far it got: 0 only the complaint, 1 the agent asked or checked, 2 asked for approval / told the status, 3 refunded or credited.
    const stage = STATUS_ONLY.has(category) ? r.pick([0, 1, 2]) : CREDIT.has(category) ? r.pick([0, 1, 1, 3, 3]) : r.pick([0, 1, 1, 2, 3, 3]);
    let mood = r.weighted([["calm", 5], ["upset", 4]]);
    const amount = r.pick([28, 45, 56, 90, 120, 185]);
    if (stage >= 1) {
      if (PHOTO.has(category)) {
        say("agent", r.pick(AGENT.photo[lang]));
        done.push("Asked the customer for a photo");
        status = "waiting_customer";
        if (stage >= 2) {
          say("customer", r.pick(CUSTOMER.photo[lang]));
          done.push("The customer sent the photo");
        }
      } else {
        say("agent", r.pick(AGENT.checking[lang]));
        done.push(STATUS_ONLY.has(category) ? "Told the customer it is being checked" : "Started checking the order");
        status = "open";
      }
    }
    if (stage >= 2 && STATUS_ONLY.has(category)) {
      say("agent", r.pick(AGENT.status[lang]));
      done.push("Told the customer the refund's status");
      status = "waiting_customer";
    } else if (stage >= 2 && !CREDIT.has(category)) {
      if (category === "missing_item") {
        say("agent", NOTE.checked, true);
        done.push("Checked the packing record (internal note)");
      }
      say("agent", NOTE.requested, true);
      say("system", "Waiting for approval");
      requests.push({ kind: "refund", status: stage >= 3 ? "approved" : "pending", amount_rupees: amount });
      done.push("Asked an admin to approve a refund");
      status = "waiting_approval";
    }
    if (stage >= 3) {
      if (CREDIT.has(category)) {
        say("agent", r.pick(AGENT.credited[lang]));
        done.push("Added a wallet credit for the delay");
      } else {
        say("agent", r.pick(AGENT.refunded[lang]));
        done.push("Refunded it to the customer's wallet");
      }
      refunds.push({ amount_rupees: CREDIT.has(category) ? r.pick([20, 40, 75]) : amount, destination: "wallet" });
      status = "waiting_customer";
      if (r.chance(0.5)) {
        say("customer", r.pick(CUSTOMER.thanks[lang]));
        mood = "calm";
      }
    } else if (r.chance(0.45)) {
      const angry = r.chance(0.5);
      say("customer", r.pick((angry ? CUSTOMER.angry : CUSTOMER.waiting)[lang]));
      mood = angry ? "angry" : "upset";
    }
    if (stage === 0) open.push("Reply to the customer", PHOTO.has(category) ? "Ask for a photo" : "Check the order");
    else if (stage === 1) open.push(PHOTO.has(category) ? "Check the photo when it comes" : STATUS_ONLY.has(category) ? "Tell the customer the status" : "Finish checking and offer the remedy");
    else if (stage === 2 && !STATUS_ONLY.has(category)) open.push("An admin approves the refund", "Tell the customer once it is paid");
    else if (stage === 2) open.push("Wait for the customer to confirm");
    else open.push("Confirm the customer is happy, then resolve");

    const thread = jsonbOrder({
      ticket_number: ticketNumber(r),
      kind: "customer",
      category,
      status,
      priority: r.weighted([["normal", 6], ["high", 3]]),
      order: { order_number: order, status: "delivered", lines: [{ name: prod.name, quantity: r.int(1, 3), affected: category !== "late_delivery" && !STATUS_ONLY.has(category) }] },
      requests,
      refunds,
      messages: msgs,
    });
    const now = stage === 0 ? "Nobody has replied yet." : status === "waiting_approval" ? "It is waiting for an admin's approval." : stage >= 3 ? "It is done; the ticket can be closed once the customer is happy." : status === "open" ? "The agent is still checking it." : "It is waiting for the customer.";
    const answer = {
      summary: `The customer reports that ${WHAT[category](v)}. ${done.length ? `So far: ${done.map((d) => d.charAt(0).toLowerCase() + d.slice(1)).join(", ")}. ` : ""}${now}${mood === "angry" ? " The customer is angry about waiting." : ""}`,
      customer_wants: WANTS[category](v),
      done_so_far: done,
      open_points: open,
      mood,
    };
    const { system, user } = frame.support_summary(thread);
    const MENTION = { missing_item: ["missing"], damaged_item: ["damaged"], wrong_item: ["wrong"], quality: ["spoiled", "not fresh"], late_delivery: ["late"], refund_status: ["refund"], payment: ["money", "payment"] };
    return {
      group: lang === "en" ? "en" : `${lang}_latn`,
      kind: `${category} stage ${stage}`,
      lang,
      system,
      user,
      answer,
      case: {
        name: `${category} at stage ${stage} (${lang})`,
        thread,
        must_mention: [MENTION[category]],
        mood_in: mood === "calm" ? ["calm", "upset"] : ["upset", "angry"],
      },
    };
  },

  evalCases() {
    return EVAL_CASES.support_summary
      .filter((c) => !c.thread.messages.some((m) => hasIndicScript(m.text)))
      .map((c) => {
        const { system, user } = frame.support_summary(c.thread);
        const lang = /\b(hai|kar|nahi|aaya)\b/i.test(JSON.stringify(c.thread)) ? "hi" : /\b(lo|ledu|raaledu|chesamu)\b/i.test(JSON.stringify(c.thread)) ? "te" : "en";
        return { name: c.name, group: lang === "en" ? "en" : `${lang}_latn`, kind: "eval", lang, scorer: "support_summary", case: c, system, user };
      });
  },

  check(ex) {
    const a = ex.answer;
    const stray = supportTs.strayNumbers([a.summary, a.customer_wants, ...a.done_so_far, ...a.open_points].join("\n"), JSON.stringify(ex.case.thread));
    if (stray.length) return `numbers not in the conversation: ${stray.join(", ")}`;
    if (a.summary.length > 800) return "summary too long";
    return null;
  },

  /** A real (reviewed) summary: no number that is not in the conversation it summarises. */
  realProblem(a, user) {
    const stray = supportTs.strayNumbers([a.summary, a.customer_wants, ...a.done_so_far, ...a.open_points].join("\n"), user);
    return stray.length ? `numbers not in the conversation: ${stray.join(", ")}` : null;
  },

  testProblem(t) {
    const { system, user } = frame.support_summary(t.case.thread);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review(ex) {
    const t = JSON.parse(ex.user.replace(/^<conversation>\n/, "").replace(/\n<\/conversation>\n\nSummarise this ticket for the agent\.$/, ""));
    return { said: t.messages.filter((m) => m.from === "customer").map((m) => m.text).join(" / "), understood: ex.answer.summary };
  },
};
