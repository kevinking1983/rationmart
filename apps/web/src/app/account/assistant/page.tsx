"use client";

import Link from "next/link";

import { LANGUAGE_CHOICE_SHOWN } from "@ration/api";

import { AssistantLanguageSelect } from "@/components/ai/Assistant";
import { Card } from "@/components/ui";
import { canListen } from "@/lib/speech";
import { useVoice } from "@/stores/voice";

/** The shopping assistant's settings in this browser: language, speaking aloud and "Hey RATION". */
export default function AssistantSettingsPage() {
  const wake = useVoice((s) => s.wake);
  const setWake = useVoice((s) => s.setWake);
  const speak = useVoice((s) => s.speak);
  const setSpeak = useVoice((s) => s.setSpeak);
  const switchWake = async (on: boolean) => {
    if (!on) return setWake(false);
    if (!canListen()) return alert("This browser cannot listen. Chrome and Edge can.");
    // Asks for the microphone now, so "Hey RATION" never asks out of the blue.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      // The text below says how speech becomes text; switching on counts as seeing the first-use note.
      useVoice.getState().setMicNoticeSeen();
      setWake(true);
    } catch {
      alert("Allow the microphone for this site in your browser to use Hey RationMart.");
    }
  };
  return (
    <div className="max-w-2xl space-y-4 py-8">
      <h1 className="text-2xl font-bold">Shopping assistant</h1>
      {LANGUAGE_CHOICE_SHOWN ? (
        <Card className="space-y-2">
          <label htmlFor="assistant-lang" className="block font-semibold">Language</label>
          <p className="text-sm text-muted">The assistant listens, speaks and asks in this language, and you can mix in English. Product names and prices stay as the store lists them.</p>
          <AssistantLanguageSelect />
        </Card>
      ) : null}
      <Card className="space-y-2">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="h-4 w-4 accent-primary" checked={speak} onChange={(e) => setSpeak(e.target.checked)} />Speak answers aloud</label>
        <p className="text-sm text-muted">Everything is also shown on screen. If your browser has no voice for it, answers are shown only.</p>
      </Card>
      <Card className="space-y-2">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="h-4 w-4 accent-primary" checked={wake} onChange={(e) => void switchWake(e.target.checked)} />“Hey RationMart”</label>
        <p className="text-sm text-muted">Off unless you switch it on. When on, RationMart listens for “Hey RationMart” only while a RationMart page is open and showing in your browser, and stops when you switch to another tab or window. It uses the microphone and more battery while it waits. Nothing is sent to RationMart until you say “Hey RationMart”; your browser&apos;s speech service turns speech into text.</p>
      </Card>
      <p className="text-sm"><Link href="/assistant/help" className="text-primary underline">How the assistant works and your privacy</Link></p>
    </div>
  );
}
