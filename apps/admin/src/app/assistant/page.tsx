"use client";

import { AdminAssistant } from "@/components/admin-assistant";
import { useAiFeature } from "@/components/ai";

/** The assistant (AI): admins everything; store staff and support what their role and locations allow. */
export default function AssistantPage() {
  const on = useAiFeature("admin_assistant");
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Assistant (AI)</h1>
        <p className="text-sm text-muted">
          Type or speak (English; Hindi or Telugu mixed in is fine). The AI only works out what you asked: figures and lists come from RATION&apos;s
          reports, and every suggestion waits for you. Accept does it through the console&apos;s own action, as you; nothing happens until you do.
        </p>
      </div>
      <AdminAssistant feature={on} />
    </div>
  );
}
