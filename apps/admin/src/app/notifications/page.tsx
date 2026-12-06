"use client";

import { useState } from "react";

import { NOTIFICATION_TABS, NotificationsPage, type Tab } from "@/components/notifications";
import { useUrlParams } from "@/lib/url-filters";

// Admin > Notifications (notify build, 0143): the reminders' topics, phrases, rules, figures and admin messages.
// messages build (0186): ?view=not_reached opens "Messages in Account" (Needs you today's line "didn't reach the phone").
export default function Page() {
  const [tab, setTab] = useState<Tab>("overview");
  useUrlParams((q) => {
    const view = q.get("view");
    if (view === "not_reached" || NOTIFICATION_TABS.includes(view as Tab)) setTab(view as Tab);
  });
  return <NotificationsPage tab={tab} setTab={setTab} />;
}
