/**
 * The right answers for the admin assistant's summary and themes requests (ADMIN_SUMMARY_SCHEMA,
 * ADMIN_THEMES_SCHEMA): written from the facts RATION worked out (admin.ts and admin_rules.ts), two to
 * four sentences with what matters most first, every number copied exactly as the facts write it.
 * Production's own check (admin.ts phrase: every number one of the facts) must accept each one;
 * make_data.mjs stops if it does not.
 */

import { figures } from "./production.mjs";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many) => (n === "1" ? one : many);
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A period label of admin_intents.ts periodRange ("today", "the last 7 days", "2026-10-01 to 2026-10-15") as said in a sentence. */
export const whenOf = (label) => {
  if (/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/.test(label)) return `from ${label}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) return `on ${label}`;
  if (/^the (last|\d+ days)/.test(label)) return `in ${label}`;
  return label;
};

/** "Orders and sales, today at RC01" -> { label: "today", at: " at RC01" }. */
const splitAt = (rest) => {
  const m = rest.match(/^(.*?)( at [A-Z]+\d+)?$/);
  return { label: m[1], at: m[2] ?? "" };
};

const CATEGORY_WORDS = {
  missing_item: "missing items", damaged_item: "damaged items", wrong_item: "wrong items", quality: "quality", late_delivery: "late deliveries", payment: "payments",
  refund_status: "refunds", rider_behaviour: "riders' behaviour", shop_issue: "B2B shops", freshness: "freshness", other: "other matters",
};

/**
 * The summary of one facts request: { summary, figures_used } (figures exactly as in the facts, the
 * most important first). `r` picks among phrasings.
 */
export const writeSummary = (title, known, r) => {
  const figs = known.figures;
  const fig = (label) => figs.find((f) => f.label === label) ?? null;
  const val = (label) => fig(label)?.value ?? null;
  const used = (...labels) => labels.map((l) => (typeof l === "string" ? fig(l) : l)).filter(Boolean);
  const s = known.sentences;
  const out = (summary, figures_used) => ({ summary: summary.replace(/\s+/g, " ").trim(), figures_used });
  // A location code is said only when its number is in the facts (production allows no other number).
  const nums = figures.numbersIn(known);
  const say = (at) => (figures.numbersInValue(at).every((x) => figures.inReports(x, nums)) ? at : "");
  let m;

  if ((m = title.match(/^Orders and sales, (.+)$/))) {
    const { label, at } = splitAt(m[1]);
    const when = whenOf(label);
    const [o, d, c, sales, avg] = ["Orders", "Delivered", "Cancelled", "Sales", "Average order"].map(val);
    if (o === "0") return c !== "0" ? out(`No orders went through${at} ${when}; ${c} ${plural(c, "was", "were")} cancelled.`, used("Orders", "Cancelled")) : out(`There were no orders${at} ${when}.`, used("Orders"));
    const most = s.map((x) => x.match(/^Most sales: (.+) \((Rs [\d,]+)\)\.$/)).find(Boolean);
    const first = r.chance(0.5)
      ? `${cap(when)}${at}: ${o} ${plural(o, "order", "orders")} and ${sales} in sales. ${d} ${plural(d, "was", "were")} delivered and ${c} cancelled${avg ? `; the average order was ${avg}` : ""}.`
      : `Sales${at} ${when} came to ${sales} from ${o} ${plural(o, "order", "orders")}, of which ${d} ${plural(d, "was", "were")} delivered and ${c} cancelled.${avg ? ` The average order was ${avg}.` : ""}`;
    return out(`${first}${most ? ` ${most[1]} sold the most (${most[2]}).` : ""}`, used("Sales", "Orders", "Delivered", "Cancelled", ...(avg ? ["Average order"] : [])));
  }

  if ((m = title.match(/^Margin, (.+)$/))) {
    const { label, at } = splitAt(m[1]);
    const when = whenOf(label);
    if (/^No delivered orders/.test(s[0] ?? "")) return out(`There were no delivered orders${at} ${when}, so there is no margin to report.`, []);
    const [sales, gross, pct] = ["Item sales", "Gross margin", "Margin %"].map(val);
    const text = r.chance(0.5)
      ? `Gross margin${at} ${when} was ${gross} on item sales of ${sales}${pct ? ` (${pct} of sales with a known cost)` : ""}.`
      : `${cap(when)}${at}, delivered orders brought ${sales} in item sales and ${gross} in gross margin${pct ? `, ${pct} of the sales with a known cost` : ""}.`;
    return out(pct ? text : `${text} Some items have no purchase cost recorded, so no margin percentage is given.`, used("Gross margin", "Item sales", ...(pct ? ["Margin %"] : [])));
  }

  if ((m = title.match(/^Stock health, last (\d+) days(.*)$/))) {
    const days = m[1];
    const avail = figs.filter((f) => / in stock$/.test(f.label)).slice(0, 3);
    const parts = [`Items in stock now: ${avail.map((f) => `${f.label.replace(/ in stock$/, "")} ${f.value}`).join("; ")}.`];
    const out1 = (s[0] ?? "").match(/Longest out of stock in the last \d+ days: (.+?) at (.+?) \(([\d.]+) hours out(, out now)?\)/);
    parts.push(out1 ? `Over the last ${days} days, ${out1[1]} at ${out1[2]} was out of stock the longest (${out1[3]} hours${out1[4] ? ", and it is out now" : ""}).` : `Nothing ran out of stock in the last ${days} days.`);
    const waste = (s[0] ?? "").match(/Waste in the last \d+ days by reason: (.+?): (\d+) units, (Rs \d+)/);
    parts.push(waste ? `The most waste was ${waste[1].toLowerCase()}: ${waste[2]} units, ${waste[3]}.` : `No waste was recorded.`);
    return out(parts.join(" "), avail);
  }

  if ((m = title.match(/^Items running low(.*)$/))) {
    const at = m[1];
    const [n, o] = [val("Items at 5 or fewer"), val("Out of stock")];
    if (n === "0") return out(`Nothing${at} is down to 5 or fewer free units.`, used("Items at 5 or fewer"));
    return out(r.chance(0.5)
      ? `${n} ${plural(n, "item", "items")}${at} ${plural(n, "is", "are")} down to 5 or fewer free units, and ${o} of them ${plural(o, "is", "are")} out of stock.`
      : `${o} ${plural(o, "item is", "items are")} out of stock${at}, and ${n} in all have 5 or fewer free units left.`, used("Items at 5 or fewer", "Out of stock"));
  }

  if ((m = title.match(/^Batches expiring within (\d+) days(.*)$/))) {
    const [d, at] = [m[1], m[2]];
    const [b, u, v, e] = ["Batches", "Units", "Value at cost", "Already expired"].map(val);
    if (b === "0") return out(`No batch${at} expires within ${d} days.`, used("Batches"));
    return out(`${b} ${plural(b, "batch", "batches")}${at} expire within ${d} days: ${u} units worth ${v} at cost.${e !== "0" ? ` ${e} of them ${plural(e, "has", "have")} already expired.` : ""}`, used("Batches", "Units", "Value at cost", ...(e !== "0" ? ["Already expired"] : [])));
  }

  if ((m = title.match(/^Unmet demand, last (\d+) days(.*)$/))) {
    const [days, at] = [m[1], say(m[2])];
    const searches = figs.filter((f) => f.label.startsWith("Searched ")).slice(0, 3);
    const started = val("Checkouts started");
    const ordered = val("Became orders");
    const text = `In the last ${days} days${at}, ${started} ${plural(started, "checkout was", "checkouts were")} started and ${ordered} became orders.` +
      (searches.length ? ` Searches that found nothing in stock most often: ${list(searches.map((f) => `${f.label.replace(/^Searched /, "")} (${f.value})`))}.` : " No search came up empty.");
    return out(text, [...used("Checkouts started", "Became orders"), ...searches]);
  }

  if ((m = title.match(/^Failed deliveries, (.+)$/))) {
    const { label, at } = splitAt(m[1]);
    const when = whenOf(label);
    const [f, v, ref, lost, back] = ["Failed deliveries", "Order value", "Refunded", "Goods lost", "Back in stock"].map(val);
    if (f === "0") return out(`No deliveries failed${at} ${when}.`, used("Failed deliveries"));
    return out(`${f} ${plural(f, "delivery", "deliveries")} failed${at} ${when}, worth ${v} in orders; ${ref} was refunded. ${back} came back into stock and ${lost} ${plural(lost, "was", "were")} lost.`, used("Failed deliveries", "Order value", "Refunded", "Back in stock", "Goods lost"));
  }

  if ((m = title.match(/^Register mismatches(.*)$/))) {
    const at = m[1];
    const n = val("Items that do not match");
    if (n === "0") return out(`Every stock register${at} adds up to the stock held.`, used("Items that do not match"));
    return out(`${n} ${plural(n, "item", "items")}${at} ${plural(n, "has a register that does", "have registers that do")} not add up to the stock held. Ask about one item and location to see where its register breaks.`, used("Items that do not match"));
  }

  if ((m = title.match(/^Riders, (.+)$/))) {
    const { label, at } = splitAt(m[1]);
    const when = whenOf(label);
    const [n, d, onTime, f] = ["Riders", "Delivered", "On time", "Failed deliveries"].map(val);
    if (n === "0") return out(`There were no rider deliveries${at} ${when}.`, used("Riders"));
    return out(`${n} ${plural(n, "rider", "riders")} delivered ${d} orders${at} ${when}${onTime ? `, ${onTime} of them on time` : ""}; ${f} ${plural(f, "delivery", "deliveries")} failed.`, used("Delivered", "Riders", ...(onTime ? ["On time"] : []), "Failed deliveries"));
  }

  if ((m = title.match(/^Tickets, (.+)$/))) {
    const when = whenOf(m[1]);
    const [o, res, open, late, avg] = ["Opened", "Resolved", "Open now", "First reply overdue now", "Average first reply"].map(val);
    const cats = figs.filter((f) => f.label.startsWith("Category "));
    if (res !== null) {
      return out(`${o} ${plural(o, "ticket was", "tickets were")} opened ${when} and ${res} resolved. ${open} ${plural(open, "is", "are")} open now, and ${late} ${plural(late, "has its", "have their")} first reply overdue.${avg ? ` The first reply took ${avg} on average.` : ""}`, used("Opened", "Resolved", "Open now", "First reply overdue now", ...(avg ? ["Average first reply"] : [])));
    }
    if (o === "0") return out(`No tickets were opened ${when}; ${open} ${plural(open, "is", "are")} open now.`, used("Opened", "Open now"));
    const top = cats[0];
    const cat = top ? top.label.replace(/^Category /, "") : null;
    return out(`${o} ${plural(o, "ticket was", "tickets were")} opened ${when}${top ? `, most of them about ${CATEGORY_WORDS[cat] ?? cat.replace(/_/g, " ")} (${top.value})` : ""}. ${open} ${plural(open, "is", "are")} open now and ${late} ${plural(late, "has its", "have their")} first reply overdue.`, used("Opened", ...(top ? [top] : []), "Open now", "First reply overdue now"));
  }

  if ((m = title.match(/^Register of (.+) at ([A-Z]+\d+)$/))) {
    const [name, code] = [m[1], m[2]];
    const parts = [];
    const m1 = s.map((x) => x.match(/^All its stock lines add up to (\d+), but the stock held is (\d+): (\d+) unit\(s\) (more|fewer) than the lines say\.$/)).find(Boolean);
    const m2 = s.map((x) => x.match(/^The first line that does not follow is the (\w+) line of ([\d-]+ [\d:]+)( \((.+)\))?: it records (\d+) after it, while the lines before it add up to (\d+)\. The stock was changed there without a line of its own\.$/)).find(Boolean);
    if (m1) parts.push(`${name} at ${code} holds ${m1[2]}, but its stock lines add up to ${m1[1]}: ${m1[3]} ${plural(m1[3], "unit", "units")} ${m1[4]} than the lines say.`);
    if (m2) parts.push(`The register first breaks at the ${m2[1]} line of ${m2[2]}${m2[3] ?? ""}, which records ${m2[5]} while the lines before it add up to ${m2[6]}: the stock was changed there without a line of its own.`);
    if (!m1 && !m2) parts.push(...s.slice(0, 3));
    else if (!m2) parts.push(s.find((x) => /^Every line follows/.test(x)) ?? "");
    return out(parts.join(" "), used("Stock held now", "Lines add up to", ...(m2 ? ["First line that does not follow, recorded after", "Lines before it add up to"] : [])));
  }

  if (title === "Why the margin moved") {
    const labels = figs.filter((f) => f.label.startsWith("Margin % ")).map((f) => f.label.replace(/^Margin % /, ""));
    const [a, b] = [val(`Margin % ${labels[0]}`), val(`Margin % ${labels[1]}`)];
    const prev = labels[1].startsWith("the ") ? `in ${labels[1]}` : labels[1];
    const first = a === "unknown" || b === "unknown" ? s[0] : `The margin was ${a} ${whenOf(labels[0])}, against ${b} ${prev}.`;
    const why = s.slice(1).filter((x) => / margin [\d.]+% to [\d.]+%/.test(x)).slice(0, 2);
    const other = s.slice(1).filter((x) => /^(Discounts|Write-offs|Refunds) went from/.test(x)).slice(0, why.length ? 1 : 2);
    return out([first, ...why, ...other].join(" "), used(`Margin % ${labels[0]}`, `Margin % ${labels[1]}`, `Gross margin ${labels[0]}`, `Gross margin ${labels[1]}`));
  }

  if (title === "What changed") {
    const l0 = figs[0].label.replace(/^Orders /, "");
    const l1 = figs[1].label.replace(/^Orders /, "");
    const moved = s.map((x) => x.match(new RegExp(`^(.+?): (.+?) ${esc(l0)} against (.+?) ${esc(l1)}(?: \\(([+-]?[\\d.]+%)\\))?\\.$`))).filter(Boolean).slice(0, 3);
    if (!moved.length) return out(s[0], []);
    const prev = l1.startsWith("the ") ? `${l1}` : l1;
    const said = moved.map((x) => {
      const verb = !x[4] ? "went" : x[4].startsWith("-") ? "fell" : "rose";
      return `${x[1].charAt(0).toLowerCase() + x[1].slice(1)} ${verb} from ${x[3]} to ${x[2]}${x[4] ? ` (${x[4]})` : ""}`;
    });
    return out(`Compared with ${prev}, ${whenOf(l0)}: ${said.join("; ")}.`, moved.flatMap((x) => used(`${x[1]} ${l0}`, `${x[1]} ${l1}`)));
  }

  if ((m = title.match(/^Daily brief, (\d{4}-\d{2}-\d{2})(.*)$/))) {
    const at = m[2];
    const t = (s[0] ?? "").match(/^Today so far.*?: (\d+) orders, sales (Rs [\d,]+), (\d+) failed deliveries, (\d+) tickets opened\.$/);
    const y = (s[1] ?? "").match(/^Yesterday: (\d+) orders, sales (Rs [\d,]+)\.$/);
    const e = (s[3] ?? "").match(/^(\d+) batch\(es\) expire within 3 days; (\d+) item\(s\) are out of stock\.$/);
    if (!t || !y || !e) return out(s.join(" "), used("Orders today", "Sales today"));
    const room = s[2] === "The control room is clear." ? "Nothing needs a person in the control room." : s[2].replace(/^Needs a person now: /, "Needing a person now: ");
    return out(`So far today${at}: ${t[1]} orders and ${t[2]} in sales (yesterday ${y[1]} orders, ${y[2]}), with ${t[3]} failed ${plural(t[3], "delivery", "deliveries")} and ${t[4]} new ${plural(t[4], "ticket", "tickets")}. ${room} ${e[1]} ${plural(e[1], "batch expires", "batches expire")} within 3 days and ${e[2]} ${plural(e[2], "item is", "items are")} out of stock.`,
      used("Orders today", "Sales today", "Failed deliveries today", "Tickets opened today", "Batches expiring within 3 days", "Items out of stock"));
  }

  if ((m = title.match(/^Suppliers, last (\d+) days$/))) {
    const days = m[1];
    if (/^No supplier orders/.test(s[0] ?? "")) return out(`No supplier orders in the last ${days} days.`, []);
    const k = (s[0] ?? "").match(/^(\d+) supplier\(s\) delivered/);
    const ot = s.map((x) => x.match(/^Least on time: (.+) \(([\d.]+)%\); most on time: (.+) \(([\d.]+)%\)\.$/)).find(Boolean);
    const pc = s.map((x) => x.match(/^(\d+) price change\(s\) above 5%\.$/)).find(Boolean);
    const parts = [`${k[1]} ${plural(k[1], "supplier", "suppliers")} delivered in the last ${days} days.`];
    if (ot) parts.push(ot[1] === ot[3] ? `${ot[1]} was on time ${ot[2]}% of the time.` : `${ot[1]} was the least on time (${ot[2]}%) and ${ot[3]} the most (${ot[4]}%).`);
    if (pc) parts.push(`${pc[1]} ${plural(pc[1], "price change was", "price changes were")} above 5%.`);
    return out(parts.join(" "), ot ? used(`${ot[1]} on time`, ...(ot[1] === ot[3] ? [] : [`${ot[3]} on time`])) : []);
  }

  if ((m = title.match(/^Stock lost, (.+)$/))) {
    const { label, at } = splitAt(m[1]);
    const when = whenOf(label);
    const [u, v] = [val("Units lost or damaged"), val("Value at cost")];
    if (u === "0") return out(`No stock was lost or damaged${at} ${when}.`, used("Units lost or damaged"));
    const most = s.map((x) => x.match(/^Most at ([A-Z]+\d+) \((Rs [\d,]+)\)\.$/)).find(Boolean);
    const day = s.map((x) => x.match(/^The worst day of the week: (\w+) \((\d+) units\)\.$/)).find(Boolean);
    const items = s.map((x) => x.match(/^Lost most: (.+)\.$/)).find(Boolean);
    const parts = [`${u} ${plural(u, "unit was", "units were")} lost or damaged${at} ${when}, ${v} at cost.`];
    if (most) parts.push(`${most[1]} lost the most (${most[2]})${day ? `, and ${day[1]} was the worst day of the week (${day[2]} units)` : ""}.`);
    if (items) parts.push(`The items lost most: ${items[1]}.`);
    return out(parts.join(" "), [...used("Units lost or damaged", "Value at cost"), ...(most ? used(`${most[1]} lost`) : [])]);
  }

  if ((m = title.match(/^Ratings, (.+)$/))) {
    const when = whenOf(m[1]);
    const [n, avg, low] = [val("Ratings"), val("Average rating"), val("Ratings of 1 or 2")];
    if (n === "0") return out(`No orders were rated ${when}.`, used("Ratings"));
    return out(`${n} ${plural(n, "order was", "orders were")} rated ${when}, ${avg} out of 5 on average; ${low} ${plural(low, "rating was", "ratings were")} 1 or 2 stars.`, used("Ratings", "Average rating", "Ratings of 1 or 2"));
  }

  if (title === "Purchase orders to place") {
    const [p, i, t, w] = [val("Purchase orders"), val("Items"), val("Total at last cost"), val("Items with no preferred supplier")];
    if (p === "0") return out(`Nothing needs ordering now by the reorder formula.${w ? ` ${w} ${plural(w, "item needs", "items need")} a preferred supplier first.` : ""}`, used("Purchase orders", ...(w ? ["Items with no preferred supplier"] : [])));
    const big = (s[0] ?? "").match(/to place: (.+?) for ([A-Z]+\d+) \((\d+) items, (Rs [\d,]+)\)/);
    return out(`The reorder formula suggests ${p} purchase ${plural(p, "order", "orders")} with ${i} ${plural(i, "item", "items")}, ${t} in all at the last cost.${big && p !== "1" ? ` The largest is ${big[1]} for ${big[2]} (${big[3]} items, ${big[4]}).` : big ? ` It is ${big[1]} for ${big[2]}.` : ""}${w ? ` ${w} ${plural(w, "item has", "items have")} no preferred supplier yet.` : ""}`,
      used("Purchase orders", "Items", "Total at last cost", ...(w ? ["Items with no preferred supplier"] : [])));
  }

  if (title === "Price cuts for batches near expiry" || title.startsWith("Price changes at ")) {
    const expiry = title.startsWith("Price cuts");
    const where = expiry ? " for batches near expiry" : say(` at ${title.replace(/^Price changes at /, "")}`);
    const n = val("Items");
    const items = figs.filter((f) => / to Rs /.test(f.value)).slice(0, 3);
    const extra = s.find((x) => /already expired: block or write them off/.test(x));
    if (n === "0") return out(`No price ${expiry ? "cut" : "change"} is suggested${where}.${extra ? ` ${extra}` : ""}`, used("Items"));
    return out(`${n} ${expiry ? plural(n, "price cut is", "price cuts are") : plural(n, "price change is", "price changes are")} suggested${where}: ${list(items.map((f) => `${f.label} from ${f.value}`))}.${extra ? ` ${extra}` : ""}`, [...used("Items"), ...items]);
  }

  if (title === "Tickets to handle first") {
    const n = val("Open tickets");
    if (n === "0") return out("There are no open tickets.", used("Open tickets"));
    const picks = [...(s[0] ?? "").matchAll(/(RTT\d+-\d+) \((.*?)\)(?=; RTT|\.$)/g)].map((x) => ({ t: x[1], why: x[2], p: val(x[1]) }));
    const [a, ...rest] = picks;
    return out(`Of ${n} open ${plural(n, "ticket", "tickets")}, handle ${a.t} first (${a.p}: ${a.why}).${rest.length ? ` Then ${list(rest.map((x) => `${x.t} (${x.p})`))}.` : ""}`, [...used("Open tickets"), ...picks.map((x) => fig(x.t))]);
  }

  if (title === "Duplicate products") {
    const n = val("Groups");
    if (n === "0") return out("No duplicate products were found.", used("Groups"));
    return out(`${n} ${plural(n, "group of products looks", "groups of products look")} like the same item. Accepting hides the duplicates from sale; their history stays.`, used("Groups"));
  }

  if ((m = title.match(/^Staffing for busy hours at ([A-Z]+\d+)$/))) {
    const at = say(` at ${m[1]}`);
    const hours = figs.filter((f) => /^\d+:00 packers and riders$/.test(f.label));
    const [staff, riders] = [val("Store staff now"), val("Riders serving it")];
    if (!hours.length) return out(`There were no orders${at} in this period, so there are no busy hours to staff. ${staff} store staff and ${riders} riders work there now.`, used("Store staff now", "Riders serving it"));
    const top = (s[0] ?? "").match(/^Busiest hours \(last \d+ days\): (\d+):00/);
    const first = hours.find((h) => top && h.label.startsWith(`${top[1]}:00`)) ?? hours[0];
    const [p, rr] = first.value.split(" and ");
    return out(`The busiest hours${at} are ${list(hours.map((h) => h.label.replace(/ packers and riders$/, "")))}. At ${first.label.replace(/ packers and riders$/, "")} the busiest day needs ${p} ${plural(p, "packer", "packers")} and ${rr} ${plural(rr, "rider", "riders")}; ${staff} store staff and ${riders} riders work there now.`,
      [first, ...used("Store staff now", "Riders serving it")]);
  }

  // Anything else: RATION's own sentences, the figures they use.
  const text = s.slice(0, 3).join(" ");
  return out(text, figs.filter((f) => f.value && text.includes(f.value)).slice(0, 6));
};

/**
 * The themes of a list of texts ({ n, text } as admin.ts sends them), with the theme of each text
 * (null: fits no theme): themes from the most texts to the fewest, and a summary with no numbers.
 */
export const writeThemes = (sent, themeOf, names, r, { reviews = false } = {}) => {
  const groups = new Map();
  for (const t of sent) {
    const k = themeOf.get(t.n);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), t.n]);
  }
  const themes = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || (names[a[0]] < names[b[0]] ? -1 : 1)).map(([k, items]) => ({ theme: names[k], items: [...items].sort((x, y) => x - y) }));
  const ts = themes.map((t) => t.theme.charAt(0).toLowerCase() + t.theme.slice(1));
  const who = reviews ? "Customers' notes" : "Customers";
  const verb = reviews ? "mostly mention" : "mostly write about";
  const summary = ts.length === 1
    ? `${who} ${verb} ${ts[0]}.`
    : r.chance(0.5)
      ? `${who} ${verb} ${ts[0]} and ${ts[1]}${ts.length > 2 ? `, followed by ${list(ts.slice(2, 4))}` : ""}.`
      : `The main themes are ${ts[0]} and ${ts[1]}.${ts.length > 2 ? ` ${cap(list(ts.slice(2, 4)))} also come up.` : ""}`;
  return { themes, summary };
};
