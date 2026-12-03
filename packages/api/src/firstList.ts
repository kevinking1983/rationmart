import type { Section } from "./stores";

/**
 * firstlist build (0149): a first monthly list in one minute (approved 3 Dec 2026). A new customer answers four
 * questions and gets a month's list to change, then adds it to the 2-day cart. No AI: the amounts come from the
 * per-person table the team sets in Console > Words, plan and freshness (ration_plan_suggest). The app and the
 * website share these words and rules; the screens are in apps/mobile (monthly-list, account/plan) and apps/web
 * (account/plan; /monthly-list opens it).
 */

export type Grain = "rice" | "wheat" | "both";
export type FoodAtHome = "veg" | "egg" | "non_veg";

/** The answers as the screens hold them: people (1 to 20), the two choices, the budget as typed in rupees. */
export interface FirstListAnswers {
  people: number | null;
  grain: Grain | null;
  food: FoodAtHome | null;
  /** Rupees as typed (digits only); empty for no budget. */
  budget: string;
}

export const EMPTY_ANSWERS: FirstListAnswers = { people: null, grain: null, food: null, budget: "" };

/** The address the Home card's "Start a list" opens on both the app and the website. */
export const FIRST_LIST_PATH = "/monthly-list";

/** The most people a list is made for (the table's limit). */
export const MAX_PEOPLE = 20;

/** The people chips: 1 to 5, then 6+ which asks the number (6 to 20). */
export const PEOPLE_CHIPS = [1, 2, 3, 4, 5, 6] as const;
export const peopleChipLabel = (n: number) => (n >= 6 ? "6+" : String(n));
/** Which chip a number of people lights up (6 and more light 6+). */
export const peopleChipFor = (people: number | null): number | null => (people == null ? null : Math.min(people, 6));
/** The number typed after 6+: digits only, held to 6..20 once something is typed. */
export const peopleFromTyped = (typed: string): number | null => {
  const n = Number(typed.replace(/[^\d]/g, "").slice(0, 2));
  return n ? Math.min(MAX_PEOPLE, Math.max(1, n)) : null;
};

export const GRAIN_CHOICES: readonly { value: Grain; label: string; sub: string }[] = [
  { value: "rice", label: "Rice", sub: "mostly rice" },
  { value: "wheat", label: "Wheat", sub: "mostly atta" },
  { value: "both", label: "Both", sub: "half and half" },
];

export const FOOD_CHOICES: readonly { value: FoodAtHome; label: string; sub: string }[] = [
  { value: "veg", label: "Veg", sub: "no eggs" },
  { value: "egg", label: "Egg", sub: "veg and eggs" },
  { value: "non_veg", label: "Non-veg", sub: "eggs and meat" },
];

/** The words of the boards (design guide section 8: about the month and the food, never the person's habits). */
export const FIRST_LIST_WORDS = {
  homeCard: "A month's ration, planned in a minute.",
  title: "Your monthly list",
  questionsLead: "A month's ration, planned in a minute.",
  questionsSub: "Four quick questions. Every amount can be changed after.",
  people: "How many people eat at home?",
  peopleMore: "How many people? (up to 20)",
  grain: "Rice or wheat, mostly?",
  food: "Food at home",
  budget: "A usual monthly budget",
  budgetOptional: "optional",
  budgetHint: "The list stays within it. Leave it empty for a full month.",
  budgetLabel: "Monthly budget (₹)",
  twoDayTitle: "Made for 2-day delivery",
  twoDaySub: "The month's groceries, on a day that suits you.",
  make: "Make my list",
  loginReason: "Log in to make your monthly list",
  listSub: "A month of staples within your budget, ready when you are. You choose what stays.",
  answers: "YOUR ANSWERS",
  answersSub: "Change an answer and tap Suggest again.",
  mostly: "Mostly",
  saved: "Saved. Open it any month and add it to your cart in one go.",
} as const;

/** What is still missing before Make my list or Suggest again can run (null: ready). */
export const answersProblem = (a: FirstListAnswers): string | null => {
  if (!a.people || a.people < 1) return "Choose how many people eat at home.";
  if (!a.grain) return "Choose rice, wheat or both.";
  if (!a.food) return "Choose veg, egg or non-veg.";
  return budgetProblem(a.budget);
};

/** The budget is optional; when typed it needs to be at least ₹100. */
export const budgetProblem = (budget: string): string | null => {
  const rupees = Number(budget.replace(/[^\d]/g, ""));
  return budget.trim() && rupees < 100 ? "A budget needs to be at least ₹100, or leave it empty for a full month." : null;
};

/** The budget in paise for the database, or null for none. */
export const budgetPaise = (budget: string): number | null => {
  const rupees = Number(budget.replace(/[^\d]/g, ""));
  return rupees > 0 ? rupees * 100 : null;
};

/** A saved budget (paise or null) as the field shows it. */
export const budgetText = (paise: number | null | undefined): string => (paise && paise > 0 ? String(Math.round(paise / 100)) : "");

/** Reads a saved list's answers back (older lists have no grain or food: those chips start empty). */
export const answersFromSaved = (saved: { monthly_budget: number | null; people: number; grain?: string | null; food?: string | null }): FirstListAnswers => ({
  people: saved.people,
  grain: (["rice", "wheat", "both"] as const).find((g) => g === saved.grain) ?? null,
  food: (["veg", "egg", "non_veg"] as const).find((f) => f === saved.food) ?? null,
  budget: budgetText(saved.monthly_budget),
});

/**
 * Which list the monthly list screen opens: the section asked for (?section=), else the list saved for the section
 * being shopped, else the newest saved list, else a first list, which is always for 2-day.
 */
export const planSection = (asked: Section | null, current: Section, savedSections: readonly Section[]): Section =>
  asked ?? (savedSections.includes(current) ? current : (savedSections[0] ?? "two_day"));

/**
 * The questions show while no monthly list is saved (or before a login), unless the customer already answered them
 * on this visit (the list is then being made) or asked for a list of a given section.
 */
export const showQuestions = (o: { signedIn: boolean; savedCount: number; answered: boolean; asked: Section | null }): boolean =>
  !o.signedIn || (o.savedCount === 0 && !o.answered && !o.asked);

/** "Add all to the 2-day cart" for a list of that section (the first list is always 2-day). */
export const addAllLabel = (section: Section): string => `Add all to the ${SECTION_WORD[section]} cart`;
export const SECTION_WORD: Record<Section, string> = { ten_min: "10-minute", two_day: "2-day", b2b: "Business" };

/** Whether Add all moves the customer to the list's section itself (2-day), rather than asking to switch first. */
export const addAllSwitches = (section: Section): boolean => section === "two_day";

const joinNames = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * The cart's line after Add all (a message the customer waits for: exactly what happened), and the lines that were
 * not added because they are out of stock, by name.
 */
export const addedFromListNote = (added: number, section: Section, outOfStock: readonly string[] = []): string[] => {
  const where = `your ${SECTION_WORD[section]} cart`;
  const lines: string[] = [];
  if (added > 0) lines.push(`${added} ${added === 1 ? "item" : "items"} from your monthly list ${added === 1 ? "is" : "are"} in ${where}.`);
  else lines.push(`Nothing from your monthly list could go in ${where} just now.`);
  if (outOfStock.length) lines.push(`${joinNames(outOfStock)} ${outOfStock.length === 1 ? "is" : "are"} out of stock, so ${outOfStock.length === 1 ? "it was" : "they were"} not added.`);
  return lines;
};

/** The second line under it in a 2-day cart. */
export const PICK_DAY_LINE = "Pick the delivery day at checkout.";
