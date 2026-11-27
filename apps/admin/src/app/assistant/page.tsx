"use client";

import { AdminAssistant } from "@/components/admin-assistant";
import { useAiFeature } from "@/components/ai";
import { PageHead } from "@/components/page-head";
import { AiBadge } from "@/components/ui";

/** The assistant (AI): admins everything; store staff and support what their role and locations allow. */
export default function AssistantPage() {
  const on = useAiFeature("admin_assistant");
  return (
    <div className="max-w-4xl space-y-4">
      <PageHead title="Assistant (AI)" tags={<AiBadge note="it suggests; you decide" />} sub={<>Type or speak (English). The AI only works out what you asked: figures and lists come from RATION&apos;s
          reports, and every suggestion waits for you. Accept does it through the console&apos;s own action, as you; nothing happens until you do.</>} />
      <AdminAssistant feature={on} />
    </div>
  );
}
