/**
 * Nothing sensitive on the phone (next-level review point 20, decided 3 Dec 2026). Three levels, in
 * every app and on the website:
 *   1. Never on the phone: phone numbers and OTPs, full addresses, orders, bills, wallet and payments,
 *      GSTIN and business details, chats, the personal parts of Home, the delivery app's customers.
 *   2. Only in the phone's locked safe (expo-secure-store): the login key and the exact delivery pin.
 *   3. Normal storage: the store's public information, the cart, recent searches, language and theme.
 *
 * This file is the plain logic both apps and the website share (no React Native imports, so the node
 * tests in scripts/phone-safe.test.mjs run it as it is): the safe that splits a value over several
 * entries, the first-launch move out of plain storage, and the delivery location split into the area
 * (normal storage) and the pin (the safe).
 */

/** The shape of AsyncStorage, of a SecureStore wrapper and of the safe below. */
export interface AsyncKeyValue {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * The most bytes one safe entry holds. Some phones refuse SecureStore values above about 2 KB (iOS
 * warns at 2048 bytes), and a login key with its profile is larger, so a value is kept in pieces.
 */
export const SAFE_PIECE_BYTES = 1800;

/** The safe's key for the exact delivery pin (customer app). */
export const PIN_KEY = "ration.pin";

/**
 * What logout leaves on the phone (decided 3 Dec 2026: everything else goes, the photo caches too).
 * Keys of each app's normal storage; the language and the theme (with Easy mode) only.
 */
export const KEEP_AT_LOGOUT = {
  mobile: ["ration.name-lang", "ration.appearance"],
  rider: ["ration-rider-assistant-lang"],
  web: ["ration.name-lang", "ration.appearance", "ration.easy"],
} as const;

/** The keys logout removes: every key but the ones kept. */
export const keysToWipe = (keys: readonly string[], keep: readonly string[]): string[] => keys.filter((k) => !keep.includes(k));

const bytesOf = (cp: number): number => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4);

/** A value cut into pieces of at most `maxBytes` UTF-8 bytes, never inside a character. */
export const piecesOf = (value: string, maxBytes = SAFE_PIECE_BYTES): string[] => {
  const pieces: string[] = [];
  let piece = "";
  let bytes = 0;
  for (const ch of value) {
    const b = bytesOf(ch.codePointAt(0) ?? 0);
    if (bytes + b > maxBytes && piece) {
      pieces.push(piece);
      piece = "";
      bytes = 0;
    }
    piece += ch;
    bytes += b;
  }
  pieces.push(piece);
  return pieces;
};

/** SecureStore keys may hold letters, digits, ".", "-" and "_" only. */
export const safeName = (key: string): string => key.replace(/[^A-Za-z0-9._-]/g, "_");

const HEADER = /^pieces:([ab]):(\d{1,3})$/;

/**
 * The locked safe: a value kept in pieces under `<key>.a0`, `<key>.a1`, ... with `<key>` saying which
 * set is current ("pieces:a:3"). A new value goes into the other set and only then becomes current,
 * so a phone switched off halfway keeps the old value whole. Reads are kept in memory (memory is not
 * the phone's storage), so a request does not wait for the safe each time.
 *
 * `plain`: the normal storage the value used to be in. The first read finds it there, writes it into
 * the safe and deletes the plain copy, so nobody is logged out by the move. If the safe cannot take
 * it, the plain copy stays for the next launch to try again. A value is never written to plain storage.
 */
export const lockedSafe = (safe: AsyncKeyValue, opts: { plain?: AsyncKeyValue | null; pieceBytes?: number } = {}): AsyncKeyValue => {
  const plain = opts.plain ?? null;
  const pieceBytes = opts.pieceBytes ?? SAFE_PIECE_BYTES;
  const memory = new Map<string, string | null>();
  // One step at a time: two writes at once could mix their pieces.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(step: () => Promise<T>): Promise<T> => {
    const run = queue.then(step, step);
    queue = run.catch(() => undefined);
    return run;
  };

  const header = async (k: string) => {
    const m = HEADER.exec((await safe.getItem(k)) ?? "");
    return m ? { set: m[1] as "a" | "b", n: Number(m[2]) } : null;
  };
  const read = async (key: string): Promise<string | null> => {
    const k = safeName(key);
    const h = await header(k);
    if (!h) return null;
    const parts = await Promise.all(Array.from({ length: h.n }, (_, i) => safe.getItem(`${k}.${h.set}${i}`)));
    return parts.some((p) => p === null) ? null : parts.join("");
  };
  const write = async (key: string, value: string) => {
    const k = safeName(key);
    const old = await header(k);
    const set = old?.set === "a" ? "b" : "a";
    const parts = piecesOf(value, pieceBytes);
    for (let i = 0; i < parts.length; i++) await safe.setItem(`${k}.${set}${i}`, parts[i]);
    await safe.setItem(k, `pieces:${set}:${parts.length}`);
    if (old) for (let i = 0; i < old.n; i++) await safe.removeItem(`${k}.${old.set}${i}`).catch(() => undefined);
  };
  const remove = async (key: string) => {
    const k = safeName(key);
    const h = await header(k).catch(() => null);
    await safe.removeItem(k);
    if (h) for (let i = 0; i < h.n; i++) await safe.removeItem(`${k}.${h.set}${i}`).catch(() => undefined);
  };

  return {
    getItem: (key) =>
      memory.has(key)
        ? Promise.resolve(memory.get(key) ?? null)
        : serial(async () => {
            if (memory.has(key)) return memory.get(key) ?? null;
            let value: string | null;
            try {
              value = await read(key);
            } catch {
              return null; // the safe could not be read now: not remembered, so the next read tries again
            }
            if (value === null && plain) {
              const old = await plain.getItem(key).catch(() => null);
              if (old !== null) {
                try {
                  await write(key, old);
                  await plain.removeItem(key);
                } catch {
                  // The safe did not take it: the plain copy stays for the next launch to move.
                }
                value = old;
              }
            }
            memory.set(key, value);
            return value;
          }),
    setItem: (key, value) =>
      serial(async () => {
        if (memory.get(key) === value) return;
        memory.set(key, value);
        try {
          await write(key, value);
        } catch {
          // Kept in memory only until the app closes; never put in plain storage instead.
        }
        if (plain) await plain.removeItem(key).catch(() => undefined);
      }),
    removeItem: (key) =>
      serial(async () => {
        if (memory.has(key) && memory.get(key) === null) return;
        memory.set(key, null);
        await remove(key).catch(() => undefined);
        if (plain) await plain.removeItem(key).catch(() => undefined);
      }),
  };
};

// ---------------------------------------------------------------------------------------------------
// The delivery location: the area in normal storage, the exact pin in the safe.
// ---------------------------------------------------------------------------------------------------

export interface Pin {
  lat: number;
  lng: number;
}

/** The delivery location as the apps hold it in memory. */
export interface DeliveryPoint extends Pin {
  /** The map's area line, set only by the map lookups (never a house, street or name). */
  area?: string;
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  addressId?: string;
  addressLabel?: string;
}

/**
 * What normal storage keeps of the delivery location: enough to open the app on the right store and
 * say roughly where. Never the house or street (line1), and never a person's name: a saved address
 * comes back fresh from the server after launch (its id is kept); any other point keeps the map's area
 * line, or its city when the point was named some other way (a one-time "For Ravi").
 */
export interface PlaceHint {
  /** The header's words: "Home" or "Work", the map's area ("Indiranagar, Bengaluru"), or the city. */
  area: string;
  city: string;
  state: string;
  pincode: string;
  addressId?: string;
  addressLabel?: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The area words kept for a location (see PlaceHint). */
export const areaOf = (loc: DeliveryPoint): string => {
  const city = loc.city?.trim() || "";
  if (loc.addressId) {
    const kind = loc.addressLabel === "home" || loc.addressLabel === "work" ? cap(loc.addressLabel) : null;
    return kind && loc.label === kind ? kind : city || "Saved address";
  }
  // Only the map lookups set `area`; a label typed or made from a name ("Ravi", "For Ravi") never stays.
  return loc.area?.trim() || city || "Selected location";
};

export const placeOf = (loc: DeliveryPoint | null | undefined): PlaceHint | null =>
  loc
    ? {
        area: areaOf(loc),
        city: loc.city ?? "",
        state: loc.state ?? "",
        pincode: loc.pincode ?? "",
        ...(loc.addressId ? { addressId: loc.addressId, addressLabel: loc.addressLabel } : {}),
      }
    : null;

const isPin = (p: unknown): p is Pin =>
  !!p && typeof p === "object" && Number.isFinite((p as Pin).lat) && Number.isFinite((p as Pin).lng);

export const pinOf = (loc: Pin | null | undefined): Pin | null => (isPin(loc) ? { lat: loc.lat, lng: loc.lng } : null);

/** The location rebuilt at launch from the kept area and the pin (line1 comes back with a saved address). */
export const locationOf = (place: PlaceHint | null | undefined, pin: Pin | null | undefined): DeliveryPoint | null =>
  place && isPin(pin)
    ? {
        lat: pin.lat,
        lng: pin.lng,
        label: place.area,
        line1: "",
        city: place.city,
        state: place.state,
        pincode: place.pincode,
        ...(place.addressId ? { addressId: place.addressId, addressLabel: place.addressLabel } : { area: place.area }),
      }
    : null;

/**
 * The persisted state turned back into the store's state (zustand's `merge`): the location from the
 * area and the pin; without a pin (the safe could not be read) the app starts as for a new visitor.
 */
export const mergeStoredPlace = <S extends object>(persisted: unknown, current: S): S => {
  const { place, pin, location: _old, ...rest } = (persisted ?? {}) as { place?: PlaceHint | null; pin?: Pin | null; location?: unknown };
  const location = locationOf(place, pin);
  if (location) return { ...current, ...rest, location };
  return { ...current, ...rest, location: null, stores: {}, store: null, status: "idle" };
};

type Stored = { state?: Record<string, unknown>; version?: number };
const parse = (raw: string | null): Stored | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Stored) : null;
  } catch {
    return null;
  }
};

/**
 * Before 3 Dec 2026 the whole delivery location was saved (house and street, the pin, sometimes a
 * name): turned into the area and the pin. Anything else is returned as it was.
 */
export const upgradeStored = (raw: string | null): string | null => {
  const obj = parse(raw);
  if (!obj?.state || !("location" in obj.state)) return raw;
  const { location, ...rest } = obj.state;
  const loc = location as DeliveryPoint | null;
  return JSON.stringify({ ...obj, state: { ...rest, place: placeOf(loc), pin: pinOf(loc) } });
};

/** The persisted state without its pin (for normal storage), and the pin alone (for the safe). */
export const splitStored = (raw: string): { plain: string; pin: string | null } => {
  const obj = parse(raw);
  if (!obj?.state) return { plain: raw, pin: null };
  const { pin, ...rest } = obj.state;
  return { plain: JSON.stringify({ ...obj, state: rest }), pin: isPin(pin) ? JSON.stringify(pinOf(pin)) : null };
};

/** The persisted state with the pin from the safe put back. */
export const joinStored = (plain: string | null, pin: string | null): string | null => {
  const obj = parse(plain);
  if (!obj?.state) return plain;
  let p: unknown = null;
  try {
    p = pin ? JSON.parse(pin) : null;
  } catch {
    p = null;
  }
  return JSON.stringify({ ...obj, state: { ...obj.state, pin: pinOf(isPin(p) ? p : null) } });
};

/**
 * Zustand storage for the location store on a phone: the pin goes into the safe, the rest into
 * normal storage. The first launch after this update moves an old saved location (and any pin left
 * in normal storage) the same way, then normal storage keeps no house, street, pin or name.
 */
export const pinInSafe = (plain: AsyncKeyValue, safe: AsyncKeyValue, pinKey = PIN_KEY) => ({
  getItem: async (name: string): Promise<string | null> => {
    const raw = await plain.getItem(name);
    const upgraded = upgradeStored(raw);
    if (upgraded === null) return null;
    const { plain: rest, pin: inline } = splitStored(upgraded);
    if (inline !== null || upgraded !== raw) {
      if (inline) await safe.setItem(pinKey, inline);
      else await safe.removeItem(pinKey);
      await plain.setItem(name, rest);
    }
    return joinStored(rest, inline ?? (await safe.getItem(pinKey)));
  },
  setItem: async (name: string, value: string): Promise<void> => {
    const { plain: rest, pin } = splitStored(value);
    if (pin) await safe.setItem(pinKey, pin);
    else await safe.removeItem(pinKey);
    await plain.setItem(name, rest);
  },
  removeItem: async (name: string): Promise<void> => {
    await plain.removeItem(name);
    await safe.removeItem(pinKey);
  },
});

/** The website's version: no locked safe in a browser, so only the old format is upgraded (sync). */
export const upgradingStorage = (ls: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }) => ({
  getItem: (name: string): string | null => {
    const raw = ls.getItem(name);
    const upgraded = upgradeStored(raw);
    if (upgraded !== raw && upgraded !== null) ls.setItem(name, upgraded);
    return upgraded;
  },
  setItem: (name: string, value: string): void => ls.setItem(name, value),
  removeItem: (name: string): void => ls.removeItem(name),
});

// ---------------------------------------------------------------------------------------------------
// The login key (riders build, 5 Dec 2026): logout always leaves the safe without it (M12), and a cold
// start on a weak network keeps the person logged in while the key is refreshed (R58). Nothing new is
// stored: these only read or remove what supabase-js already keeps in the safe.
// ---------------------------------------------------------------------------------------------------

/** supabase-js's name for the login key in storage: "sb-<first part of the server's host>-auth-token". */
export const loginKeyOf = (supabaseUrl: string): string => `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;

/** Every entry supabase-js keeps for a login: the key itself, the user beside it, a sign-in's code verifier. */
export const loginEntries = (key: string): string[] => [key, `${key}-user`, `${key}-code-verifier`];

/** The parts of a stored login the apps look at (the stored value is supabase-js's session). */
export interface StoredLogin {
  access_token: string;
  refresh_token: string;
  /** Seconds since 1970 when the access token runs out. */
  expires_at: number;
  user: { id: string };
}

/** The stored login, or null when there is none or it is not one. */
export const storedLogin = (raw: string | null): StoredLogin | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredLogin> | null;
    return v && typeof v.access_token === "string" && typeof v.refresh_token === "string" && Number.isFinite(v.expires_at)
      && typeof v.user?.id === "string"
      ? (v as StoredLogin)
      : null;
  } catch {
    return null;
  }
};

/** supabase-js refreshes the access token this long before it runs out (its EXPIRY_MARGIN_MS). */
export const LOGIN_REFRESH_MARGIN_MS = 90_000;

/** Does opening with this login wait for a refresh over the network? */
export const loginNeedsRefresh = (login: StoredLogin, now = Date.now()): boolean => login.expires_at * 1000 - now < LOGIN_REFRESH_MARGIN_MS;

/**
 * Logout on the phone (M12). The login key leaves the safe first, whatever the network does: with an
 * expired key and no internet, supabase-js's own sign-out tried a refresh, failed, and left the key in
 * the safe, so the next launch with internet logged the person in again. Then supabase-js signs out
 * (it finds no key, so it needs no network and tells the app "signed out"), and, while the old access
 * token is still good, the server is asked to end that login too (best effort, not waited for).
 */
export const signOutOnPhone = async (opts: {
  safe: AsyncKeyValue;
  key: string;
  signOut: () => Promise<unknown>;
  revoke?: (accessToken: string) => Promise<unknown>;
  now?: number;
}): Promise<void> => {
  const login = storedLogin(await opts.safe.getItem(opts.key).catch(() => null));
  for (const k of loginEntries(opts.key)) await opts.safe.removeItem(k).catch(() => undefined);
  if (login && opts.revoke && !loginNeedsRefresh(login, opts.now)) void opts.revoke(login.access_token).catch(() => undefined);
  await opts.signOut().catch(() => undefined);
};

/**
 * customer build (b2 apps): the login service ended the login by itself (the refresh key refused: the
 * account closed by an admin, the login revoked). supabase-js only says "signed out"; the logout
 * clean-up (cart, location, cached account data, saved photos and searches) must run then too, as for
 * a person's own Log out. True for a "signed out" event that ended a login and did not come from the
 * app's own signOut() (which cleans up itself).
 */
export const endedByServer = (event: string, hadSession: boolean, signingOut: boolean): boolean =>
  event === "SIGNED_OUT" && hadSession && !signingOut;

/**
 * rvcust (review of the customer build, finding 1): was there a login when "signed out" came? Still
 * starting counts. A saved login the server refuses at start-up (revoked or the account closed while
 * the browser or app was shut) is removed by supabase-js before getSession() answers, so the store has
 * no session yet. supabase-js says "signed out" only when it removes a saved login (or another tab
 * logged out), never for a visitor who had none, so "still starting" cannot catch a visitor.
 */
export const hadLogin = (state: { session: unknown; status: string }): boolean => !!state.session || state.status === "loading";

/**
 * rvcust (finding 1): the clean-up when the server ends a login, listening from the moment the auth
 * store's file loads. supabase-js starts as soon as its client is made and reports a refused saved login
 * once, when its start-up is done, to the listeners it has then: a store's initialise() (run once the
 * page or app has drawn) can come too late to hear it, and the next person on the phone or computer
 * would find the cart, the location, the pending photo and the site's data.
 */
export const cleanUpWhenServerEnds = (
  auth: { onAuthStateChange: (callback: (event: string) => void) => unknown },
  store: { state: () => { session: unknown; status: string }; signingOut: () => boolean; cleanUp: () => void },
): void => {
  auth.onAuthStateChange((event) => {
    if (endedByServer(event, hadLogin(store.state()), store.signingOut())) store.cleanUp();
  });
};

/**
 * A cold start (R58). With a login key past its hour, supabase-js refreshes it before answering, and on
 * a weak network it tries for up to about 30 s, then answers "no login" (the key stays in the safe):
 * the splash stayed up all that time, then the person was shown logged out. Now a stored login that
 * needs a refresh is used at once ("kept"): the person stays logged in, supabase-js refreshes in the
 * background and its events (token refreshed, or signed out when the server ended the login) reach
 * the app as usual. Otherwise the answer is supabase-js's own.
 */
export const startLogin = async <S>(opts: {
  readStored: () => Promise<string | null>;
  getSession: () => Promise<S | null>;
  now?: number;
}): Promise<{ session: S | null; kept: boolean }> => {
  const login = storedLogin(await opts.readStored().catch(() => null));
  if (login && loginNeedsRefresh(login, opts.now)) {
    void opts.getSession().catch(() => null);
    return { session: login as unknown as S, kept: true };
  }
  return { session: await opts.getSession(), kept: false };
};
