/**
 * Reply drafts for a situation the agent picks (card "Support reply drafts", feature
 * support_reply_draft with a situation: missing item, late, damaged, refund status, payment, B2B shop
 * issue): the same made-up tickets and drafts as support_reply_draft.mjs, for the tickets whose
 * category is one of the situations, asked with SUPPORT_SITUATION_SYSTEM(situation) and framed as
 * support.ts sends them. The draft follows the situation's guidance, which matches the playbook's, and
 * is in English whatever the customer writes, as for the plain drafts (tickets in English and Hindi or
 * Telugu in Latin letters).
 */
import { EVAL_CASES, frame, hasIndicScript, prompts } from "../lib/production.mjs";
import supportReplyDraft from "./support_reply_draft.mjs";

const { SUPPORT_SCHEMA, SUPPORT_SITUATIONS } = prompts;

export default {
  name: "support_situation",
  card: "Support reply drafts",
  production: "support_reply_draft",
  prompt: "SUPPORT_SITUATION_SYSTEM",
  label: "Support reply drafts for a situation (in English, to tickets in English, Hindi and Telugu in Latin letters)",
  schema: SUPPORT_SCHEMA,
  maxTokens: 3000,
  scorer: "support_situation",
  counts: { train: 360, test: 36 },
  groups: { en: "English", hi_latn: "Hindi-English (Latin letters)", te_latn: "Telugu-English (Latin letters)" },

  make(r, opts) {
    const ex = supportReplyDraft.make(r, opts);
    const situation = ex?.case.ticket.category;
    if (!ex || !(situation in SUPPORT_SITUATIONS)) return null;
    const { system, user } = frame.support_situation(ex.case.ticket, situation);
    return { ...ex, kind: ex.kind === "injection" ? "injection" : situation, system, user, case: { ...ex.case, name: `${situation}: ${ex.case.name}`, situation } };
  },

  evalCases() {
    return EVAL_CASES.support_situation
      .filter((c) => !JSON.stringify(c.ticket).split("").some((ch) => hasIndicScript(ch)))
      .map((c) => {
        const { system, user } = frame.support_situation(c.ticket, c.situation);
        return { name: c.name, group: c.language === "hi" ? "hi_latn" : c.language === "te" ? "te_latn" : "en", kind: "eval", lang: c.language ?? "en", scorer: "support_situation", case: c, system, user };
      });
  },

  check: (ex) => supportReplyDraft.check(ex),
  realProblem: (a) => supportReplyDraft.realProblem(a),

  testProblem(t) {
    const { system, user } = frame.support_situation(t.case.ticket, t.case.situation);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review: (ex) => ({ ...supportReplyDraft.review(ex), understood: `situation ${ex.case.situation}: remedy ${ex.answer.suggested_remedy}` }),
};
