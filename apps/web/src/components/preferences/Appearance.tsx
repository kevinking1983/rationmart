"use client";

import type { AppearanceMode } from "@ration/shared";

import { Card, Segmented } from "@/components/ui";
import { useAppearance } from "@/stores/appearance";

const MODES: { value: AppearanceMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "Auto" },
];

/**
 * Account > Settings: Appearance (Light / Dark / Auto, Auto following this device) and Easy mode
 * (bigger text). Kept in this browser. A setting, never promoted at the top of a page (the owner's rule 1).
 */
export function AppearanceSettings() {
  const { mode, setMode, easyMode, setEasyMode } = useAppearance();
  return (
    <Card className="divide-y divide-line-soft py-1">
      <div className="flex flex-wrap items-center gap-3 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-label font-bold">Appearance</h2>
          <p className="text-small text-muted">Auto follows your device</p>
        </div>
        <Segmented options={MODES} value={mode} onChange={setMode} label="Appearance" className="w-44" />
      </div>
      <label className="flex cursor-pointer items-center gap-3 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-label font-bold">Easy mode</span>
          <span className="block text-small text-muted">Bigger text, fewer buttons</span>
        </span>
        <input type="checkbox" role="switch" checked={easyMode} onChange={(e) => setEasyMode(e.target.checked)} className="h-5 w-5 accent-primary" aria-label="Easy mode: bigger text, fewer buttons" />
      </label>
    </Card>
  );
}
