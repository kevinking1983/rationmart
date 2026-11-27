"use client";

import Link from "next/link";

import { LANGUAGE_CHOICE_SHOWN } from "@ration/api";

import { AssistantLanguageSelect } from "@/components/ai/Assistant";
import { PageHead, Toggle } from "@/components/account/parts";
import { Card } from "@/components/ui";
import { canListen } from "@/lib/speech";
import { useVoice } from "@/stores/voice";

/** The shopping assistant's settings in this browser: language, speaking aloud and "Mira" (the wake word, decided 28 Nov 2026). */
export default function AssistantSettingsPage() {
  const wake = useVoice((s) => s.wake);
  const setWake = useVoice((s) => s.setWake);
  const speak = useVoice((s) => s.speak);
  const setSpeak = useVoice((s) => s.setSpeak);
  const switchWake = async (on: boolean) => {
    if (!on) return setWake(false);
    if (!canListen()) return alert("This browser cannot listen. Chrome and Edge can.");
    // Asks for the microphone now, so "Mira" never asks out of the blue.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      // The text below says how speech becomes text; switching on counts as seeing the first-use note.
      useVoice.getState().setMicNoticeSeen();
      setWake(true);
    } catch {
      alert("Allow the microphone for this site in your browser to use “Mira”.");
    }
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Shopping assistant" back="/account" />
      {LANGUAGE_CHOICE_SHOWN ? (
        <Card className="space-y-2">
          <label htmlFor="assistant-lang" className="block font-semibold">Language</label>
          <p className="text-body text-muted">The assistant listens, speaks and asks in this language, and you can mix in English. Product names and prices stay as the store lists them.</p>
          <AssistantLanguageSelect />
        </Card>
      ) : null}
      <Card className="space-y-2">
        <Toggle checked={speak} onChange={setSpeak} label={<span className="text-card-title font-extrabold">Speak answers aloud</span>} />
        <p className="text-body text-muted">Everything is also shown on screen. If your browser has no voice for it, answers are shown only.</p>
      </Card>
      <Card className="space-y-2">
        <Toggle checked={wake} onChange={(on) => void switchWake(on)} label={<span className="text-card-title font-extrabold">Listen for “Mira”</span>} />
        <p className="text-body text-muted">Off unless you switch it on. When on, RationMart listens for “Mira” only while a RationMart page is open and showing in your browser, and stops when you switch to another tab or window. It uses the microphone and more battery while it waits. Nothing is sent to RationMart until you say “Mira”; your browser&apos;s speech service turns speech into text.</p>
      </Card>
      <p className="text-body"><Link href="/assistant/help" className="text-primary-ink underline">How the assistant works and your privacy</Link></p>
    </div>
  );
}
