import { create } from "zustand";

import { EMPTY_NOTE, type DeliveryNote } from "@ration/api";

import type { DeliveryLocation } from "@/stores/location";

import type { Instruction } from "../cart/checkoutRules";

/** A place for the receiver: picked on the map, or shared by them through "Ask for their location". */
export interface ReceiverPoint {
  lat: number;
  lng: number;
  /** The receiver's own house line (shared), or empty when picked on the map (the form asks for it). */
  house: string;
  /** The area as the map names it ("Kondapur, Hyderabad"). */
  area: string;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  /** Set when the receiver shared it themselves (the rider then sees "location shared by <name>"). */
  requestId: string | null;
  /** leftovers build (0185): the floor (0 ground) and the lift, for heavy items (shared by the receiver, or chosen in the sheet). */
  floor?: number | null;
  lift?: boolean | null;
}

/** "Someone else" (or a new family address) being typed in the sheet. */
export interface ReceiverDraft {
  name: string;
  phone: string;
  /** A new family address: "Amma & Nanna". */
  forName: string;
  house: string;
  point: ReceiverPoint | null;
  save: boolean;
  /** "Ask <name> for their location": the open request, polled while the sheet is open. */
  request: { id: string; token: string } | null;
  /** leftovers build (0185): the floor and the lift, asked as the address forms ask them. */
  floor: number | null;
  lift: boolean | null;
}

/** An order for someone else that is not saved for next time: its address is made at Place order. */
export interface OneTimeReceiver {
  name: string;
  phone: string;
  point: ReceiverPoint;
}

export const EMPTY_DRAFT: ReceiverDraft = { name: "", phone: "", forName: "", house: "", point: null, save: true, request: null, floor: null, lift: null };

interface WhoState {
  /** The checkout's "Who is this order for?" sheet is open (closed while the map picker is in front). */
  open: boolean;
  /** Which of the sheet's three choices is showing; "family-new" is the add-family form. */
  tab: "me" | "family" | "family-new" | "someone_else";
  draft: ReceiverDraft;
  /** The map picker was opened from the sheet: reopen it with the picked point on return. */
  picking: { from: { lat: number; lng: number } | null } | null;
  oneTime: OneTimeReceiver | null;
  /** Where the customer was before sending to someone else for one time (put back after that order). */
  before: DeliveryLocation | null;
  /**
   * The note for the delivery partner and the ticked instruction tiles. checkout build (0176, point
   * 127): filled in from the chosen address's saved ones (read from the server, never kept on the
   * phone); a change is for this order unless "Save for next time" is ticked.
   */
  note: string;
  tiles: Instruction[];
  /** The saved address the note was filled in from, and what it had saved then. */
  notesFor: string | null;
  saved: DeliveryNote;
  /** "Save for next time": the customer's own tick, or null for the default (saveNoteDefault). */
  saveNote: boolean | null;
  /** The "Is this order for someone else?" question was answered for this point. */
  askedAt: { lat: number; lng: number } | null;
  set: (patch: Partial<Omit<WhoState, "set" | "setDraft" | "reset">>) => void;
  setDraft: (patch: Partial<ReceiverDraft>) => void;
  /** After an order is placed: nothing of this checkout is kept. */
  reset: () => void;
}

/** The checkout's own state for who the order is for (not saved on the phone: one checkout's). */
export const useWho = create<WhoState>()((set) => ({
  open: false,
  tab: "me",
  draft: EMPTY_DRAFT,
  picking: null,
  oneTime: null,
  before: null,
  note: "",
  tiles: [],
  notesFor: null,
  saved: EMPTY_NOTE,
  saveNote: null,
  askedAt: null,
  set: (patch) => set(patch),
  setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: () => set({ open: false, tab: "me", draft: EMPTY_DRAFT, picking: null, oneTime: null, before: null, note: "", tiles: [], notesFor: null, saved: EMPTY_NOTE, saveNote: null, askedAt: null }),
}));
