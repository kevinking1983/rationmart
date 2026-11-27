"use client";

import { useParams } from "next/navigation";

import { EmptyState } from "@/components/page-head";
import { Spinner } from "@/components/ui";
import { extensionPage, useExtension } from "@/extension";

/** A built-in extension's pages: /x/<key>... (src/extension). Without one, or for anyone it is not for, nothing is here. */
export default function ExtensionPageRoute() {
  const { slug } = useParams<{ slug: string[] }>();
  const { on, checking, failed } = useExtension();
  if (checking) return <Spinner />;
  if (failed) return <EmptyState title="This page is not answering right now" hint="It is tried again shortly. Refresh in a minute." />;
  const found = on ? extensionPage(slug ?? []) : null;
  if (!found) return <EmptyState title="This page is not available here" hint="Pick a page from the menu on the left." />;
  return <found.Page path={found.path} />;
}
