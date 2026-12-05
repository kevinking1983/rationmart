import type { Metadata } from "next";
import Link from "next/link";
import { word } from "@ration/shared/src/words";

export const metadata: Metadata = { title: word("assistant.howTheShoppingAssistant") };

/** Customer help: the shopping assistant in plain words. */
export default function AssistantHelpPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-4 py-8 text-[15px] leading-relaxed">
      <h1 className="text-display font-black leading-tight">{word("assistant.howTheShoppingAssistant")}</h1>
      <p>{word("assistant.tellRationmartWhatYou")}</p>
      <h2 className="text-lg font-semibold">{word("assistant.whatHappens")}</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>{word("assistant.yourPhoneOrBrowser")}</li>
        <li>{word("assistant.rationmartSAiReads")}<b>{word("common.ai")}</b>{word("assistant.onScreen")}</li>
        <li>{word("assistant.rationmartFindsThemAt")}</li>
        <li>{word("assistant.ifSeveralItemsFit")}</li>
        <li>{word("assistant.youCheckWhatIt")}<b>{word("common.addToCart")}</b>{word("assistant.changeAnyLineWith")}<b>{word("common.edit")}</b>{word("assistant.orPress")}<b>{word("common.reject")}</b>{word("assistant.nothingGoesInYour")}</li>
        <li>{word("assistant.youPayAtCheckout")}</li>
      </ol>
      <h2 className="text-lg font-semibold">{word("assistant.askItAnythingAbout")}</h2>
      <p>{word("assistant.besidesAddingItemsYou")}</p>
      <p>{word("assistant.theAiOnlyWorks")}<b>{word("common.accept")}</b>, <b>{word("common.edit")}</b>{word("common.and")}<b>{word("common.reject")}</b>{word("assistant.nothingHappensUntilYou")}</p>
      <p>{word("assistant.placedOrdersCannotBe")}</p>
      <h2 className="text-lg font-semibold">{word("common.photos")}</h2>
      <p>{word("assistant.takeAPhotoOf")}</p>
      <h2 className="text-lg font-semibold">{word("common.search")}</h2>
      <p>{word("assistant.inSearchAskRationmart")}</p>
      <h2 className="text-lg font-semibold">{word("assistant.sayMira")}</h2>
      <p>{word("assistant.ourAssistantAnswersTo")}<Link href="/account/assistant" className="text-primary-ink underline">{word("assistant.accountShoppingAssistant")}</Link>{word("assistant.inTheAppAccount")}</p>
      <h2 className="text-lg font-semibold">{word("assistant.suggestionsYouChoose")}</h2>
      <p>{word("assistant.afterAddingItemsThe")}<Link href="/account/memory" className="text-primary-ink underline">{word("common.whatRationmartRemembers")}</Link>.</p>
      <h2 className="text-lg font-semibold">{word("common.yourPrivacy")}</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>{word("assistant.yourDeviceTurnsSpeech")}</li>
        <li>{word("assistant.onlyYourWordsGo")}</li>
        <li>{word("assistant.theConversationStaysOn")}</li>
        <li>{word("assistant.youCanUseRationmart")}</li>
      </ul>
    </article>
  );
}
