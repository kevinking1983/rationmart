"use client";

import type { AppearanceMode } from "@ration/shared";

import { Group, Toggle } from "@/components/account/parts";
import { Segmented } from "@/components/ui";
import { useAppearance } from "@/stores/appearance";

const MODES: { value: AppearanceMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "Auto" },
];

/** Easy mode: bigger text, fewer buttons (kept in this browser). A row of Account > Settings. */
export function EasyModeRow() {
  const { easyMode, setEasyMode } = useAppearance();
  return (
    <li className="px-4 py-3">
      <Toggle checked={easyMode} onChange={setEasyMode} label={<span className="text-card-title font-extrabold">Easy mode</span>} sub="Bigger text, fewer buttons" />
    </li>
  );
}

/** Appearance: Light / Dark / Auto, Auto following this device. A row of Account > Settings. */
export function AppearanceRow() {
  const { mode, setMode } = useAppearance();
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-extrabold leading-tight">Appearance</p>
        <p className="mt-0.5 text-caption text-muted">Auto follows your device</p>
      </div>
      <Segmented options={MODES} value={mode} onChange={setMode} label="Appearance" className="w-48" />
    </li>
  );
}

/**
 * Account > Settings: Appearance and Easy mode. A setting, never promoted at the top of a page (the
 * owner's rule 1).
 */
export function AppearanceSettings() {
  return (
    <Group label="Appearance">
      <EasyModeRow />
      <AppearanceRow />
    </Group>
  );
}
