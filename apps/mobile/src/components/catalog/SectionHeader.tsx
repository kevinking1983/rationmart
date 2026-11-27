import { SectionHead } from "@/components/ui";

/** Older name for SectionHead (components/ui), kept for the screens not converted yet. */
export function SectionHeader({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
  return <SectionHead title={title} onAction={onSeeAll} />;
}
