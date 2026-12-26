// src/components/Video/PlayerPanel/QualityTab.tsx
//
// The Quality tab of the TV player's settings panel: the delivery tiers
// from resolveAvailableTiers. Choosing a tier is remembered per title
// upstream (implicit remember-last-choice); a tier the server withholds is
// listed with the reason and cannot be chosen.
import { memo } from "react";

import { PanelNote, PanelRow } from "./PanelRow";

import { QualityTierId, QualityTierOption } from "@/src/utils/qualityTiers";

export interface QualityTabProps {
  tiers: QualityTierOption[];
  activeTier: QualityTierId;
  onSelectTier: (tier: QualityTierId) => void;
  isSwitching?: boolean;
  // True after an automatic §8 descent — the list explains why the active
  // tier is not what the viewer picked.
  hasDescended?: boolean;
  /** What is playing now, in the badge's words. Facts from the server. */
  nowPlaying?: string | null;
}

export const QualityList = memo(
  ({
    tiers,
    activeTier,
    onSelectTier,
    isSwitching = false,
    hasDescended = false,
    nowPlaying = null,
  }: QualityTabProps) => {
    const status = isSwitching
      ? "Switching…"
      : nowPlaying
        ? `Playing: ${nowPlaying}`
        : null;
    return (
      <>
        {status ? <PanelNote>{status}</PanelNote> : null}
        {tiers.map((tier) => {
          const unavailable = !!tier.unavailableReason;
          const applied = tier.id === activeTier && !unavailable;
          return (
            <PanelRow
              key={tier.id}
              label={tier.label}
              detail={unavailable ? tier.unavailableReason : tier.description}
              applied={applied}
              disabled={unavailable}
              entry={applied}
              // The active tier too: choosing it again is what makes it
              // the remembered choice after an automatic descent.
              onPress={() => {
                if (!isSwitching) onSelectTier(tier.id);
              }}
              accessibilityLabel={`Quality ${tier.label}`}
            />
          );
        })}
        {hasDescended ? (
          <PanelNote>Quality was reduced after a playback error.</PanelNote>
        ) : null}
      </>
    );
  },
);
QualityList.displayName = "QualityList";
