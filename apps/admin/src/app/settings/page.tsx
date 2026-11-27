"use client";

import type { AdminSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AppDownloadSettingsCard } from "@/components/app-download";
import { BannedGoodsSettingsCard } from "@/components/banned-goods";
import { CatalogSettingsCard } from "@/components/browse";
import { CloudServerSettingsCard } from "@/components/cloud-server";
// discover build (0118): the home rows (on or off, minimums, combo names).
import { HomeRowsSettingsCard } from "@/components/home-rows";
import { ConsoleControlsCards } from "@/components/console-controls";
// forothers build (0120): orders for someone else.
import { ForOthersSettingsCard } from "@/components/for-others";
import { FamilyCartSettingsCard } from "@/components/family-cart";
import { OpeningSoonCard, ReviewerLoginsCard } from "@/components/opening-soon";
import { OptionRow, type OptionScope } from "@/components/option-row";
import { OrderWaitSettingsCard } from "@/components/order-wait";
import { OwnerSettingsCard } from "@/components/owner-settings";
// photocall build (0121): when to try again after no answer on a handwritten list.
import { PhotoOrderSettingsCard } from "@/components/photo-order-settings";
import { PricingSettingsCard } from "@/components/prices";
import { SettingChanges } from "@/components/setting-changes";
import { SmsMessagesCard } from "@/components/sms-messages";
// details build (0109): the shelf life by kind.
import { ShelfLifeSettingsCard } from "@/components/shelf-life";
import { StoreOpsSettingsCard } from "@/components/store-ops";
import { Card, Spinner } from "@/components/ui";
import { ExtensionSettingsCards } from "@/extension";
import { describeError, ownerSettings, qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

type Flag = { [K in keyof AdminSettings]: AdminSettings[K] extends boolean ? K : never }[keyof AdminSettings];
type Option = { key: Flag; label: string; scope: OptionScope; hint: string };

// Sub-settings, one card each. Every option is a statement answered by a "Yes" tick; the hint says
// what happens ticked and unticked.
const GROUPS: { title: string; hint: string; options: Option[] }[] = [
  {
    title: "Freshness promise",
    hint: "Items in categories with a freshness promise (Admin > Words, plan and freshness) reach customers with at least that many days before expiry, or they get a full refund through support (issue: Close to its expiry date or not fresh). Picking skips batches that would break the promise; if nothing else is left the order still goes and shows in the control room.",
    options: [
      { key: "freshness_promise", label: "Keep the freshness promise", scope: "10 min, 2 day (B2C)", hint: "Ticked: product pages show the promise and picking keeps it. Unticked: the promise is hidden and picking takes the first to expire as usual." },
    ],
  },
];

export default function SettingsPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get, enabled: admin });
  // The owner's card shows only to the company owner (the database checks it again on every change).
  const owner = useQuery({ queryKey: qk.isOwner, queryFn: ownerSettings.isOwner, enabled: admin });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: tools.settings.set,
    onSuccess: (s) => {
      setError(null);
      qc.setQueryData(qk.adminSettings, s);
    },
    onError: (e) => setError(describeError(e)),
  });

  if (!admin) return <p className="text-muted">Only admins can change these settings.</p>;
  const s = settings.data;
  if (!s) return <Spinner />;

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted">Brackets say which sections an option is for: 10 min, 2 day, B2B, or 10 min and 2 day (B2C).</p>
        <p className="text-sm text-muted">Every change is logged under the admin who made it: &ldquo;Last changes&rdquo; under each card, and all of them on <Link href="/settings/log" className="font-semibold text-primary">Settings changes</Link>.</p>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {/* Settings > Company (brandlegal build): the details every page and bill shows live on the Company page. */}
      <Card title="Company">
        <p className="text-sm text-muted">
          Registered office, CIN, GSTIN, FSSAI licence (or &ldquo;applied for&rdquo;), support phone and email, the grievance officer and the trademark sign: the website&apos;s footer, About and Contact, both apps and the legal pages show them.{" "}
          <Link href="/company" className="font-semibold text-primary">Open Company</Link>
        </p>
      </Card>
      {GROUPS.map((g) => (
        <Card key={g.title} title={g.title}>
          <p className="mb-4 text-xs text-muted">{g.hint}</p>
          <div className="space-y-4">
            {g.options.map((o, i) => (
              <OptionRow key={o.key} n={i + 1} label={o.label} scope={o.scope} hint={o.hint} checked={!!s[o.key]} disabled={save.isPending} onChange={(v) => save.mutate({ [o.key]: v })} />
            ))}
          </div>
          <SettingChanges setting="console_options" />
        </Card>
      ))}
      <OrderWaitSettingsCard />
      <StoreOpsSettingsCard />
      {/* photocall build (0121): handwritten lists, always call. */}
      <PhotoOrderSettingsCard />
      <PricingSettingsCard />
      <CatalogSettingsCard />
      {/* discover build (0118). */}
      <HomeRowsSettingsCard />
      <ShelfLifeSettingsCard />
      <ConsoleControlsCards />
      <AppDownloadSettingsCard />
      <SmsMessagesCard />
      {/* opensoon build: applying before any store opens. */}
      <OpeningSoonCard />
      <ReviewerLoginsCard />
      {/* Banned goods (0110, the "banned" build). */}
      <BannedGoodsSettingsCard />
      {/* Production on the cloud server (0115, cloud build): the laptop AI rule and the backup copies. */}
      <CloudServerSettingsCard />
      {/* Order for someone else (0120, forothers build): the new-address distance and how long links work. */}
      <ForOthersSettingsCard />
      {/* familycart build (0122): the family cart's limits. */}
      <FamilyCartSettingsCard />
      {owner.data ? <OwnerSettingsCard /> : null}
      <ExtensionSettingsCards />
    </div>
  );
}
