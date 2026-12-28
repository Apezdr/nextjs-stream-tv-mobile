// src/components/Video/PlayerPanel/RestartButton.tsx
//
// Restart from the beginning, in the TV player's title row beside Back.
//
// Restarting loses the viewer's place, so it takes two presses: the first
// makes the button say so, the second restarts. The first is forgotten when
// the focus moves away, and when the controls go (which is also what a
// viewer who presses once and waits gets).
import { memo, useCallback, useState } from "react";

import PlayerButton from "./PlayerButton";

/** What the button is called, and what it says after the first press. */
export const RESTART_NAME = "Restart from beginning";
export const RESTART_CONFIRM = "Press again to restart";
/** What a screen reader is told while there is nothing to restart. */
export const RESTART_NOT_READY = "Restart from beginning, not ready yet";

interface RestartButtonProps {
  onRestart: () => void;
  /** False while the controls are hidden, to keep the focus off it. */
  focusable?: boolean;
  /**
   * False while there is nothing to restart: the video has no length yet,
   * or an episode is being switched. The button is then drawn faint and a
   * press does nothing.
   */
  ready?: boolean;
}

const RestartButton = memo(
  ({ onRestart, focusable = true, ready = true }: RestartButtonProps) => {
    const [armed, setArmed] = useState(false);
    // A first press does not outlast the controls, or the video it was for.
    if (armed && (!focusable || !ready)) setArmed(false);

    const handlePress = useCallback(() => {
      if (!ready) return;
      if (armed) {
        setArmed(false);
        onRestart();
      } else {
        setArmed(true);
      }
    }, [armed, ready, onRestart]);
    const disarm = useCallback(() => setArmed(false), []);

    return (
      <PlayerButton
        icon="play-skip-back"
        label={armed ? RESTART_CONFIRM : null}
        onPress={handlePress}
        onBlur={disarm}
        focusable={focusable}
        dimmed={!ready}
        accessibilityLabel={
          !ready ? RESTART_NOT_READY : armed ? RESTART_CONFIRM : RESTART_NAME
        }
        testID="player-button-restart"
      />
    );
  },
);
RestartButton.displayName = "RestartButton";

export default RestartButton;
