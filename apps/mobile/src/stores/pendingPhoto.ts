import { create } from "zustand";

/**
 * A list photo the customer chose to send to the store after the AI could not read it well. It is
 * held in memory only, handed to the photo-order screen, and stored only if they send that order.
 */
export type PendingPhoto = { uri: string; mimeType: string };
export const usePendingPhoto = create<{ photo: PendingPhoto | null; set: (photo: PendingPhoto | null) => void }>()((set) => ({ photo: null, set: (photo) => set({ photo }) }));
