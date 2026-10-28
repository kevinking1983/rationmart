import type { ComponentType } from "react";

import type { PinMapProps } from "./PinMap";

/**
 * MapLibre is a native module that Expo Go does not include. Load the pin map lazily and
 * render nothing there, so the confirm screen still works from the address text alone.
 */
const loadPinMap = (): ComponentType<PinMapProps> | null => {
  try {
    // Only the map file loads MapLibre (through its `import`). Requiring the package here as well
    // resolved to its CommonJS build next to the ES build, registering every native view twice
    // ("Tried to register two views with the same name MLRNCamera"), so the map never showed.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("./PinMap") as { PinMap: ComponentType<PinMapProps> }).PinMap;
  } catch (e) {
    // Shows in the Metro window: tells why the map is missing from this build.
    if (__DEV__) console.warn("In-app pin map unavailable:", e);
    return null;
  }
};

const NativePinMap = loadPinMap();

export function PinMapOrNothing(props: PinMapProps) {
  return NativePinMap ? <NativePinMap {...props} /> : null;
}

export const pinMapAvailable = NativePinMap !== null;
