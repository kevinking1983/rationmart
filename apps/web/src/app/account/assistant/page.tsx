"use client";

import Link from "next/link";

import { LANGUAGE_CHOICE_SHOWN } from "@ration/api";

import { AssistantLanguageSelect } from "@/components/ai/Assistant";
import { PageHead, Toggle } from "@/components/account/parts";
import { Card } from "@/components/ui";
import { canListen } from "@/lib/speech";
import { switchWakeOn, useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

/** The shopping assistant's settings in this browser: language, speaking aloud and "Mira" (the wake word, decided 28 Nov 2026). */
export default function AssistantSettingsPage() {
  const wake = useVoice((s) => s.wake);
  const setWake = useVoice((s) => s.setWake);
  const speak = useVoice((s) => s.speak);
  const setSpeak = useVoice((s) => s.setSpeak);
  const switchWake = async (on: boolean) => {
    if (!on) return setWake(false);
    // w-shop build: the wake phrase is "Mira"; switching on asks for the microphone first (stores/voice.ts).
    const problem = await switchWakeOn(canListen());
    if (problem) alert(problem);
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("account.shoppingAssistant")} back="/account" />
      {LANGUAGE_CHOICE_SHOWN ? (
        <Card className="space-y-2">
          <label htmlFor="assistant-lang" className="block font-semibold">{word("account.language")}</label>
          <p className="text-body text-muted">{word("account.theAssistantListensSpeaks")}</p>
          <AssistantLanguageSelect />
        </Card>
      ) : null}
      <Card className="space-y-2">
        <Toggle checked={speak} onChange={setSpeak} label={<span className="text-card-title font-extrabold">{word("account.speakAnswersAloud")}</span>} />
        <p className="text-body text-muted">{word("account.everythingIsAlsoShown")}</p>
      </Card>
      <Card className="space-y-2">
        <Toggle checked={wake} onChange={(on) => void switchWake(on)} label={<span className="text-card-title font-extrabold">{word("account.listenForMira2")}</span>} />
        <p className="text-body text-muted">{word("account.offUnlessYouSwitch")}</p>
      </Card>
      <p className="text-body"><Link href="/assistant/help" className="text-primary-ink underline">{word("common.howTheAssistantWorks")}</Link></p>
    </div>
  );
}
