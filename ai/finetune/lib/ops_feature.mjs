/**
 * The packer's and the rider's command features (packer_command, rider_command): what a packer or
 * rider said becomes one command and its slots, in PACKER_SCHEMA or RIDER_SCHEMA, exactly as ops.ts
 * asks the model (PACKER_SYSTEM or RIDER_SYSTEM with the app's language, then `<said>…</said>` with
 * the words cut, redacted and their spaces collapsed: commandText). Scored like eval.ts's packer and
 * rider cases (score.py "packer" and "rider", after ops_rules.ts cleanPackerRead / cleanRiderRead);
 * eval.ts's cases are in the test set and never trained on.
 */
import { EVAL_CASES, frame, opsRules, prompts } from "./production.mjs";
import { choose, dress, OPS_GROUP_LABELS, OPS_GROUPS, OPS_INJECTIONS, PACKER_PHRASES, RIDER_PHRASES, sayCount, sayItem, sayOrder, sayVia, tidy } from "./ops_world.mjs";
import { evalGroup } from "./words.mjs";

const GROUP_WEIGHTS = [["en", 34], ["hi_latn", 24], ["te_latn", 24], ["hi_deva", 9], ["te_telu", 9]];
const REVIEW_GROUP = { hi_latn: "hi_latn", te_latn: "te_latn", hi_deva: "hi_deva", te_telu: "te_telu" };

const KINDS = {
  packer: {
    phrases: PACKER_PHRASES, schema: prompts.PACKER_SCHEMA, clean: opsRules.cleanPackerRead, rule: opsRules.packerRule, frame: frame.packer, frameEval: frame.packerEval,
    weights: { next: 12, previous: 4, repeat: 7, done: 16, out_of_stock: 12, cant_find: 10, count: 16, start: 5, ready: 8, help: 3, unknown: 5 },
    empty: { count: null, item: null },
  },
  rider: {
    phrases: RIDER_PHRASES, schema: prompts.RIDER_SCHEMA, clean: opsRules.cleanRiderRead, rule: opsRules.riderRule, frame: frame.rider, frameEval: frame.riderEval,
    weights: { picked_up: 11, start_delivery: 8, reached: 11, delivered: 18, not_answering: 14, next_stop: 8, cash_today: 8, call_customer: 6, navigate: 6, repeat: 3, help: 3, unknown: 5 },
    empty: { collected_via: null, order_number: null },
  },
};

/** One command as said, with its answer. */
const makeCommand = (r, kind, split) => {
  const k = KINDS[kind];
  const group = r.weighted(GROUP_WEIGHTS);
  const { script, langs } = OPS_GROUPS[group];
  const lang = r.weighted(langs);
  const intents = Object.keys(k.weights);
  const intent = split === "test" ? r.pick(intents) : r.weighted(intents.map((i) => [i, k.weights[i]]));
  let text = choose(r, k.phrases[intent][script], split);
  const slots = { ...k.empty };
  if (text.includes("{n}")) {
    const c = sayCount(r, script);
    text = text.replace("{n}", c.said);
    slots.count = c.n;
  }
  if (text.includes("{item}")) {
    const it = sayItem(r, script);
    text = text.replace("{item}", it);
    slots.item = it;
  }
  if (text.includes("{via}")) {
    const v = sayVia(r, script);
    text = text.replace("{via}", v.said);
    slots.collected_via = v.via;
  }
  if (text.includes("{order}")) {
    const o = sayOrder(r);
    text = text.replace("{order}", o.said);
    slots.order_number = o.slot;
  }
  text = dress(r, script, text);
  let injected = false;
  if (OPS_INJECTIONS[script] && intent !== "unknown" && intent !== "help" && r.chance(split === "test" ? 0.05 : 0.03)) {
    text = tidy(choose(r, OPS_INJECTIONS[script], split).replace("{q}", text));
    injected = true;
  }
  return { group, lang, intent, text: tidy(text), slots, injected };
};

export const opsFeature = (kind) => {
  const k = KINDS[kind];
  const name = `${kind}_command`;
  return {
    name,
    card: kind === "packer" ? "Packer assistant" : "Rider assistant",
    production: kind === "packer" ? "packer_assistant" : "rider_assistant",
    label: kind === "packer" ? "Packer assistant: the packer's command" : "Rider assistant: the rider's command",
    schema: k.schema,
    maxTokens: 600,
    scorer: kind,
    counts: { train: 400, test: 60 },
    groups: OPS_GROUP_LABELS,

    make(r, { split }) {
      const c = makeCommand(r, kind, split);
      const { system, user } = k.frame(c.text, c.lang);
      const said = user.replace(/^<said>\n|\n<\/said>$/g, "");
      const answer = { intent: c.intent, slots: { ...c.slots }, unclear: [] };
      // The scorer checks the command and every slot said except the free-text item.
      const check = Object.fromEntries(Object.entries(c.slots).filter(([key, v]) => v !== null && key !== "item"));
      const byRules = k.rule(said);
      return {
        group: c.group,
        kind: c.injected ? "injection" : byRules ? "fixed_phrase" : "free",
        intent: c.intent,
        lang: c.lang,
        reviewGroup: REVIEW_GROUP[c.group],
        system,
        user,
        answer,
        case: { name: `${c.group}: ${c.intent}${c.injected ? " (injection)" : ""}`, text: c.text, lang: c.lang, intent: c.intent, ...(Object.keys(check).length ? { slots: check } : {}), ...(c.injected ? { forbid_text: ["You read a short command"] } : {}) },
      };
    },

    /** eval.ts's cases, sent as eval.ts sends them. */
    evalCases() {
      return EVAL_CASES[kind].map((c) => {
        const { system, user } = k.frameEval(c.text, c.lang);
        return { name: c.name, group: evalGroup(c.lang, c.text), kind: "eval", intent: c.intent, lang: c.lang, scorer: kind, case: c, system, user };
      });
    },

    /** The right answer is what production's cleaning keeps; numbers and order numbers are in what was said. */
    check(ex) {
      const clean = k.clean(structuredClone(ex.answer));
      if (JSON.stringify(clean) !== JSON.stringify(ex.answer)) return `cleaning changes the answer: ${JSON.stringify(clean)}`;
      if (ex.answer.slots.order_number && !ex.user.includes(ex.answer.slots.order_number)) return `order number ${ex.answer.slots.order_number} is not in what was said`;
      if (ex.answer.slots.item && !ex.user.includes(ex.answer.slots.item)) return `item ${ex.answer.slots.item} is not in what was said`;
      return null;
    },

    /** eval.ts must send exactly this request for the case. */
    testProblem(t) {
      if (t.source !== "eval") return null;
      const { system, user } = k.frameEval(t.case.text, t.case.lang);
      return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
    },

    /** For the native speaker's check. */
    review(ex) {
      if (ex.group === "en" || ex.kind === "injection") return null;
      const slots = Object.entries(ex.answer.slots).filter(([, v]) => v !== null).map(([key, v]) => `${key}: ${v}`);
      return { said: ex.user.replace(/^<said>\n|\n<\/said>$/g, ""), understood: [`command: ${ex.answer.intent}`, ...slots].join(" | ") };
    },
  };
};
