"use client";

import { ProductRequestsView } from "@/components/home-rows";
import { NotForRole } from "@/components/page-head";
import { isAdmin, useAuth } from "@/stores/auth";

/** Console > Product requests (discover build, 0118): admins, as the other catalogue pages. */
export default function ProductRequestsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Product requests" />;
  return <ProductRequestsView />;
}
