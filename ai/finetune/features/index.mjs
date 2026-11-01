/**
 * The features the fine-tuning kit trains and measures, in the order the notebook shows them.
 * To add a feature (for example the admin assistant's intents): write one module next to these,
 * modelled on assistant.mjs (intents and slots) or ask_data.mjs (a question and a plan), and add it
 * to this list. A module gives: name, card (its card on the AI features page), production (the
 * ai_features key), schema, maxTokens, scorer, counts, make(), and optionally evalCases(), check(),
 * testProblem() and review(). score.py scores it with the scorer it names; only a new kind of
 * answer needs a new scorer there. Then run make_data.mjs and build_notebook.py.
 */
import askData from "./ask_data.mjs";
import assistant from "./assistant.mjs";
import listToCart from "./list_to_cart.mjs";
import reportDigest from "./report_digest.mjs";
import smartSearch from "./smart_search.mjs";
import supportReplyDraft from "./support_reply_draft.mjs";

export const FEATURES = [assistant, smartSearch, listToCart, supportReplyDraft, askData, reportDigest];
