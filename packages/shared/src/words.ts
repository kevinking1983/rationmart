// Point 141: the customer app's and the website's screen words come from one list (en.ts), so Telugu and
// Hindi later only need the list translated. English is the only language shown today.
// word("area.key") gives the words; a line with a value inside has {name} in the list and is filled from
// the second argument, giving exactly the text the screen wrote before: word("cart.items", { count }).
import { en } from "./words/en";

export type WordKey = keyof typeof en;

const list: Record<WordKey, string> = en;

export function word(key: WordKey, values?: Record<string, unknown>): string {
  const text = list[key];
  if (!values) return text;
  // The same conversion a template literal makes (`${value}`), so a value shows exactly as before.
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in values ? `${values[name]}` : all));
}
