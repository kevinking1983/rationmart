import { EMPTY_ANSWERS, type FirstListAnswers } from "@ration/api";
import { create } from "zustand";

/**
 * firstlist build (0149): the first monthly list's answers while the customer logs in or moves from the questions to
 * the list (the login page returns here by the router, so memory is enough), and the checkout's line after "Add all
 * to the 2-day cart". In memory only: nothing is written to the browser, and both are gone when the tab closes.
 */
interface FirstListState {
  answers: FirstListAnswers;
  /** Make my list was tapped: the list screen makes the list from these answers (for 2-day) until it is saved. */
  made: boolean;
  setAnswers: (answers: FirstListAnswers) => void;
  make: (answers: FirstListAnswers) => void;
  /** The list was saved: from now on Account > Your monthly list opens on it. */
  done: () => void;
}

export const useFirstList = create<FirstListState>()((set) => ({
  answers: EMPTY_ANSWERS,
  made: false,
  setAnswers: (answers) => set({ answers }),
  make: (answers) => set({ answers, made: true }),
  done: () => set({ made: false }),
}));

/** The cart's line after adding the monthly list ("14 items from your monthly list are in your 2-day cart."). */
export const useListAddedNote = create<{ lines: string[] | null; set: (lines: string[] | null) => void }>()((set) => ({
  lines: null,
  set: (lines) => set({ lines }),
}));
