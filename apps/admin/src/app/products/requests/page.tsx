"use client";

import { ProductRequestsView } from "@/components/home-rows";
import { isAdmin, useAuth } from "@/stores/auth";

/** Console > Product requests (discover build, 0118): admins, as the other catalogue pages. */
export default function ProductRequestsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  if (!adminUser) return <p className="text-muted">Only admins see product requests.</p>;
  return <ProductRequestsView />;
}
