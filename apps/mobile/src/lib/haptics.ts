import * as Haptics from "expo-haptics";

/**
 * Tap feedback is a nicety: when the phone (or a stale native build) cannot vibrate, carry on
 * silently instead of surfacing an error.
 */
const quietly = (run: () => Promise<void>) => {
  try {
    void run().catch(() => undefined);
  } catch {
    // Native module missing or out of date.
  }
};

export const tapFeedback = () => quietly(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
export const selectionFeedback = () => quietly(() => Haptics.selectionAsync());
