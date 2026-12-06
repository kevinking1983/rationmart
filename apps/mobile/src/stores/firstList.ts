import AsyncStorage from "@react-native-async-storage/async-storage";
import { EMPTY_ANSWERS, type FirstListAnswers } from "@ration/api";
import { create } from "zustand";

/**
 * firstlist build (0149): the first monthly list's answers while the customer logs in or moves from the questions to
 * the list, and the cart's line after "Add all to the 2-day cart". In memory, and (leftovers build) the answers alone
 * are also kept on the phone while a visitor logs in, so closing the app to read the login code loses nothing: under
 * FIRST_LIST_KEY (level 3: how many eat at home, rice or wheat, veg or not, a budget; no name, phone or address), for
 * a day at most, gone once the list is saved and at logout (lib/wipe.ts empties every key but language and theme).
 */
interface FirstListState {
  answers: FirstListAnswers;
  /** Make my list was tapped: the list screen makes the list from these answers (for 2-day) until it is saved. */
  made: boolean;
  setAnswers: (answers: FirstListAnswers) => void;
  /** keep: a visitor going to the login (leftovers build): the answers are kept on the phone until the list is made. */
  make: (answers: FirstListAnswers, keep?: boolean) => void;
  /** The list was saved: from now on Account > Your monthly list opens on it. */
  done: () => void;
}

/** leftovers build: the answers kept through the login (scripts/phone-safe.test.mjs lists it, level 3). */
const FIRST_LIST_KEY = "ration.first-list-answers";
/** Kept a day at most. */
const FIRST_LIST_KEEP_MS = 24 * 60 * 60 * 1000;

export const useFirstList = create<FirstListState>()((set) => ({
  answers: EMPTY_ANSWERS,
  made: false,
  setAnswers: (answers) => set({ answers }),
  make: (answers, keep = false) => {
    set({ answers, made: true });
    if (keep) void AsyncStorage.setItem(FIRST_LIST_KEY, JSON.stringify({ answers, at: Date.now() })).catch(() => undefined);
  },
  done: () => {
    set({ made: false });
    void AsyncStorage.removeItem(FIRST_LIST_KEY).catch(() => undefined);
  },
}));

const isAnswers = (a: unknown): a is FirstListAnswers => {
  const x = a as FirstListAnswers | null;
  return !!x && typeof x === "object" && (x.people === null || typeof x.people === "number") && typeof x.budget === "string";
};

/** leftovers build: at launch, answers kept through a login the app was closed in are taken back (a day at most). */
export const restoreFirstList = async (): Promise<void> => {
  try {
    const raw = await AsyncStorage.getItem(FIRST_LIST_KEY);
    if (!raw) return;
    const kept = JSON.parse(raw) as { answers?: unknown; at?: number };
    if (!isAnswers(kept.answers) || typeof kept.at !== "number" || Date.now() - kept.at > FIRST_LIST_KEEP_MS) {
      await AsyncStorage.removeItem(FIRST_LIST_KEY);
      return;
    }
    if (!useFirstList.getState().made) useFirstList.setState({ answers: kept.answers, made: true });
  } catch {
    // Storage busy or unreadable: the questions are asked again.
  }
};

/** The cart's line after adding the monthly list ("14 items from your monthly list are in your 2-day cart."). */
export const useListAddedNote = create<{ lines: string[] | null; set: (lines: string[] | null) => void }>()((set) => ({
  lines: null,
  set: (lines) => set({ lines }),
}));
