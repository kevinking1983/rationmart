"use client";

import { useParams } from "next/navigation";

import { Spinner } from "@/components/ui";
import { extensionPage, useExtension } from "@/extension";

/** A built-in extension's pages: /x/<key>... (src/extension). Without one, or for anyone it is not for, nothing is here. */
export default function ExtensionPageRoute() {
  const { slug } = useParams<{ slug: string[] }>();
  const { on, checking, failed } = useExtension();
  if (checking) return <Spinner />;
  if (failed) return <p className="text-muted">This page is not answering right now. It is tried again shortly.</p>;
  const found = on ? extensionPage(slug ?? []) : null;
  if (!found) return <p className="text-muted">This page is not available here.</p>;
  return <found.Page path={found.path} />;
}
