import type { MetadataRoute } from "next";

import { env } from "@/lib/env";
import { PRIVATE_PATHS } from "@/lib/privatePaths";

/** Search engines: the catalogue and the public pages; never a customer's own pages. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS, "/download/"] },
    sitemap: `${env.siteUrl}/sitemap.xml`,
  };
}
