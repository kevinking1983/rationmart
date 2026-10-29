"use client";

import { create } from "zustand";

/**
 * A list photo the customer chose to send to the store after the AI could not read it well. It is
 * held in memory only, handed to the photo-order page, and stored only if they send that order.
 */
export const usePendingPhoto = create<{ file: File | null; set: (file: File | null) => void }>()((set) => ({ file: null, set: (file) => set({ file }) }));
