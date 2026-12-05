"use client";

import { DEFAULT_PREFERENCES, VEG_HOME_CHOICE, VEG_HOME_LABEL, VEG_HOME_NOTE, VEG_HOME_TEXT, VEG_HOME_TITLE, type VegHome } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";

import { RunsOut } from "@/components/preferences/RunsOut";
import { PageHead } from "@/components/account/parts";
import { Button, Card, Spinner } from "@/components/ui";
import { preferencesApi, queryKeys } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/** What RATION remembers about your shopping: see it, change it, delete it. */
export default function MemoryPage() {
  const qc = useQueryClient();
  const { status } = useAuth();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const memory = useQuery({ queryKey: queryKeys.memory(userId), queryFn: preferencesApi.memory, enabled: !!userId });
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.memory(userId) });
    void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) });
    void qc.invalidateQueries({ queryKey: ["never-substitute"] });
    // rv-home (0159): Home's packages follow the switch and a cleared history at once (both start with "home").
    void qc.invalidateQueries({ queryKey: ["home"] });
  };
  const save = useMutation({ mutationFn: preferencesApi.save, onSuccess: refresh });
  // veg build (0180): a new Vegetarian home choice refreshes every list already loaded (categories, search,
  // suggestions, the monthly list); the choice shows at once while it saves.
  const saveVeg = useMutation({ mutationFn: preferencesApi.save, onSuccess: () => void qc.invalidateQueries() });
  const vegHome: VegHome = (saveVeg.isPending ? saveVeg.variables?.veg_home : current.veg_home) ?? "off";
  const unpin = useMutation({ mutationFn: (productId: string) => preferencesApi.setNeverSubstitute(productId, false), onSuccess: refresh });
  const unpair = useMutation({ mutationFn: (p: { product_id: string; suggest_id: string }) => preferencesApi.setPairing(p.product_id, p.suggest_id, false), onSuccess: refresh });
  const unalert = useMutation({ mutationFn: (a: { store_id: string; product_id: string }) => preferencesApi.stockAlert(a.store_id, a.product_id, false), onSuccess: refresh });
  const clear = useMutation({ mutationFn: preferencesApi.clearHistory, onSuccess: refresh });
  const forget = useMutation({ mutationFn: preferencesApi.forget, onSuccess: refresh });
  if (status !== "signed_in") return <div className="py-10"><Card><p>{word("account.logInToSee")}<Link href="/login" className="text-primary-ink underline">{word("common.logIn")}</Link></p></Card></div>;
  const m = memory.data;

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("common.whatRationmartRemembers")} sub={word("account.theseAreTheOnly")} back="/account" />
      {/* checkout build (0176, point 135): no choice any more; the store always calls first. */}
      <Card><RunsOut /></Card>
      {/* Kept from the old choice, shown only while some remain, so they can be removed. */}
      {m?.never_substitute.length ? (
        <Card>
          <h2 className="text-card-title font-extrabold">{word("account.itemsNeverToReplace")}</h2>
          <p className="mt-1 text-caption text-muted">{word("account.savedBeforeTheStore")}</p>
          <ul className="mt-2 divide-y divide-line-soft text-body">
            {m.never_substitute.map((p) => <li key={p.product_id} className="flex items-center justify-between py-2"><span>{p.name} <span className="text-muted">· {p.unit_label}</span></span><button className="text-caption text-danger-ink" onClick={() => unpin.mutate(p.product_id)}>{word("common.remove")}</button></li>)}
          </ul>
        </Card>
      ) : null}
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.suggestTogether")}</h2>
        {m?.pairings?.length ? (
          <ul className="mt-2 divide-y divide-line-soft text-body">
            {m.pairings.map((p) => (
              <li key={`${p.product_id}-${p.suggest_id}`} className="flex items-center justify-between gap-2 py-2">
                <span>{word("account.suggest")}{p.suggest_name} <span className="text-muted">· {p.suggest_unit_label}</span>{word("account.whenIAdd")}{p.name}</span>
                <button className="text-caption text-danger-ink" onClick={() => unpair.mutate(p)} aria-label={word("account.stopSuggestingWith", { suggest_name: p.suggest_name, name: p.name })}>{word("common.remove")}</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-body text-muted">{word("account.noneWhenTheShopping")}</p>}
      </Card>
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.tellMeWhenIt")}</h2>
        {m?.stock_alerts?.length ? (
          <ul className="mt-2 divide-y divide-line-soft text-body">
            {m.stock_alerts.map((a) => (
              <li key={`${a.store_id}-${a.product_id}`} className="flex items-center justify-between gap-2 py-2">
                <span>{a.name} <span className="text-muted">· {a.unit_label} · {a.store_name} · {a.back ? word("account.backInStock") : word("account.waiting")}</span></span>
                <button className="text-caption text-danger-ink" onClick={() => unalert.mutate(a)} aria-label={word("account.stopTellingMeAbout", { name: a.name })}>{word("common.remove")}</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-body text-muted">{word("account.noneAskTheShopping")}</p>}
      </Card>
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.suggestionsFromYourOrders")}</h2>
        <label className="mt-2 flex items-start gap-2 text-body">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={current.personal_suggestions !== false} onChange={(e) => save.mutate({ ...current, personal_suggestions: e.target.checked })} />
          <span>{word("account.suggestMyUsualItems")}</span>
        </label>
      </Card>
      {/* veg build (0180, point 136): saved on the server with the other choices; Home, categories, search,
          suggestions, reminders and the smart monthly list follow it. */}
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.vegetarianHome")}</h2>
        <label className="mt-2 flex items-start gap-2 text-body">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={vegHome !== "off"} onChange={(e) => saveVeg.mutate({ ...current, veg_home: e.target.checked ? "bottom" : "off" })} />
          <span>{VEG_HOME_TITLE}. <span className="text-muted">{VEG_HOME_TEXT}</span></span>
        </label>
        {vegHome !== "off" ? (
          <fieldset className="mt-3 space-y-2 pl-6 text-body">
            <legend className="text-caption font-bold">{VEG_HOME_CHOICE}</legend>
            {(["bottom", "hide"] as const).map((v) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="veg-home" className="h-4 w-4 accent-primary" checked={vegHome === v} onChange={() => saveVeg.mutate({ ...current, veg_home: v })} />
                <span>{VEG_HOME_LABEL[v]}</span>
              </label>
            ))}
            <p className="text-caption text-muted">{VEG_HOME_NOTE}</p>
          </fieldset>
        ) : null}
      </Card>
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.yourShoppingHistory")}</h2>
        {memory.isLoading ? <Spinner /> : m ? (
          <div className="mt-1 space-y-2 text-body">
            <p>{m.history.searches}{word("account.searches")}{m.history.views}{word("account.productViewsAnd")}{m.history.cart_changes}{word("account.cartChangesUsedOnly")}</p>
            {m.history.recent_searches.length ? <p className="text-muted">{word("account.recentSearches")}{m.history.recent_searches.join(", ")}</p> : null}
            {/* discover build (0118): "Recently viewed" on Home. */}
            {m.history.recently_viewed ? <p className="text-muted">{word("account.recentlyViewed")}{m.history.recently_viewed} {m.history.recently_viewed === 1 ? word("account.product") : word("account.products")}{word("account.shownOnHomeSo")}</p> : null}
            <Button variant="secondary" loading={clear.isPending} onClick={() => confirm(word("account.clearYourShoppingHistorySearches")) && clear.mutate()}>{word("account.clearMyShoppingHistory")}</Button>
          </div>
        ) : null}
      </Card>
      <Button variant="ghost" loading={forget.isPending} onClick={() => confirm(word("account.forgetYourPreferencesThey")) && forget.mutate()}>{word("account.forgetAllMyPreferences")}</Button>
      <p className="text-caption text-muted">{word("account.yourOrdersAndPayments")}<Link href="/account/delete" className="text-primary-ink underline">{word("account.deleteMyAccount")}</Link>.</p>
    </div>
  );
}
