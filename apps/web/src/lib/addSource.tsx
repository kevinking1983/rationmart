"use client";

import type { AddSource } from "@ration/api";
import { createContext, useContext, type ReactNode } from "react";

// search build (0191, review point 148): where an add to cart comes from. A screen wraps its results or its Home
// place in <AddSourceProvider>; every ADD inside (AddButton, the sizes' ADD) sends it with the add, for Reports >
// Search quality. An ADD with no provider around it sends none (it counts as "other").
const AddSourceContext = createContext<AddSource | null>(null);

export function AddSourceProvider({ source, children }: { source: AddSource | null; children: ReactNode }) {
  return <AddSourceContext.Provider value={source}>{children}</AddSourceContext.Provider>;
}

/** The source of the ADD buttons here, or null. */
export const useAddSource = (): AddSource | null => useContext(AddSourceContext);
