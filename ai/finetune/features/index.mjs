/**
 * The features the fine-tuning kit trains and measures, in the order the notebook shows them.
 * To add a feature: write one module next to these, modelled on assistant.mjs or admin_intents.mjs
 * (intents and slots), ask_data.mjs (a question and a plan) or admin_summary.mjs (a request captured
 * from production's own handler as it runs), and add it to this list. A module gives: name, card (its card on the AI features page), production (the
 * ai_features key), schema, maxTokens, scorer, counts, make(), and optionally evalCases(), check(),
 * testProblem() and review(). score.py scores it with the scorer it names; only a new kind of
 * answer needs a new scorer there. Then run make_data.mjs and build_notebook.py.
 */
import adminDrafts from "./admin_drafts.mjs";
import adminIntents from "./admin_intents.mjs";
import adminSummary from "./admin_summary.mjs";
import adminThemes from "./admin_themes.mjs";
import askData from "./ask_data.mjs";
import assistant from "./assistant.mjs";
import listToCart from "./list_to_cart.mjs";
import packerCommand from "./packer_command.mjs";
import reportDigest from "./report_digest.mjs";
import riderCommand from "./rider_command.mjs";
import smartSearch from "./smart_search.mjs";
import supportReplyDraft from "./support_reply_draft.mjs";
import supportSituation from "./support_situation.mjs";
import supportSummary from "./support_summary.mjs";
import supportTranslate from "./support_translate.mjs";
import supportTriage from "./support_triage.mjs";

export const FEATURES = [assistant, smartSearch, listToCart, supportReplyDraft, askData, reportDigest, adminIntents, adminSummary, adminThemes, adminDrafts, supportTriage, supportSummary, supportTranslate, supportSituation, packerCommand, riderCommand];
