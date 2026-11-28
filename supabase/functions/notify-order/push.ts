/**
 * hunt-server: a push that cannot be delivered (Expo or ntfy down, a timeout, an answer that is not
 * JSON) must not stop the rest of the notification. Before, the error ended the whole call, so with
 * Expo down the "order placed" SMS (sent after the push) and the status SMS after a rider alert
 * were never sent, and nothing retries them.
 */
export const neverFails = async (what: string, send: () => Promise<number>, log: (line: string) => void = console.error): Promise<number> => {
  try {
    return await send();
  } catch (e) {
    log(`notify-order: ${what} push not delivered (${e instanceof Error ? e.message : String(e)})`);
    return 0;
  }
};
