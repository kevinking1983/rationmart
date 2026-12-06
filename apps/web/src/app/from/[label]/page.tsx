"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { keepLinkLabel } from "@/lib/arrival";

/**
 * sources build (0190, review point 151): a poster's, leaflet's or message's link, rationmart.in/from/<label>.
 * It keeps the label in this tab (no cookie) until the person logs in, then opens Home.
 */
export default function FromLinkPage() {
  const params = useParams<{ label: string }>();
  const router = useRouter();
  useEffect(() => {
    keepLinkLabel(params.label);
    router.replace("/");
  }, [params.label, router]);
  return null;
}
