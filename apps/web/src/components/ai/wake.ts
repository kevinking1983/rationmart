/**
 * The wake phrase on the website: "Mira" (decided 28 Nov 2026; it replaces "Hey RationMart").
 *
 * Speech services write the name several ways ("Mira", "Meera", "Myra", "Mirah", in Hindi or Telugu
 * letters), so all of them wake the assistant. The name wakes it at the start of what was heard or
 * after a greeting ("Hey Mira", "OK Meera"), never in the middle of a sentence ("my friend Meera
 * said"), so the assistant is not opened by talk around the screen. Anything said after the name is
 * handed to the assistant ("Mira, add 2 kg onions" -> "add 2 kg onions").
 *
 * The website's own copy (w-shop build): the shared detector in packages/api (Assistant.wakePhrase)
 * still knows the older phrase; the app's build changes that one.
 */
const NAME = "(?:mira+h?|meera+h?|myra|meira|मीरा|मिरा|మీరా|మిరా)";
const END = "(?=$|[\\s,.!?:।])";
/** A greeting, then the name, anywhere in what was heard. */
const GREETED = new RegExp(`(?:^|[\\s,.!?])(?:hey|hi|ok|okay|hello|हे|हाय|హే|హాయ్)[\\s,]*${NAME}${END}`, "iu");
/** The name alone at the start of what was heard, or of a new sentence in it. */
const ALONE = new RegExp(`(?:^|[.!?।]\\s*)${NAME}${END}`, "iu");

/** Whether the wake phrase was heard, and anything said after it. */
export const miraWake = (text: string): { heard: boolean; rest: string } => {
  const t = text.trim();
  const m = GREETED.exec(t) ?? ALONE.exec(t);
  if (!m) return { heard: false, rest: "" };
  return { heard: true, rest: t.slice(m.index + m[0].length).replace(/^[\s,.!?:।]+/, "").trim() };
};

/** The wake phrase as the screens say it. */
export const WAKE_WORD = "Mira";
