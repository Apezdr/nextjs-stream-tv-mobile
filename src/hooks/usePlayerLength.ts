// src/hooks/usePlayerLength.ts
import type { VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";

/**
 * A length a player reports, in seconds, or 0 when it is not a length.
 *
 * A player has no length until its source has loaded. On Android it says so
 * with a number while a source that replaced another loads (a quality change,
 * the next episode): `duration` reads about -9.2e15, media3's "time not set"
 * divided into seconds. Taken as a length it is negative, and everything
 * drawn only for a title with a length went away for the load.
 */
export function knownLength(reported: unknown): number {
  return typeof reported === "number" &&
    Number.isFinite(reported) &&
    reported > 0
    ? reported
    : 0;
}

/**
 * The length of what `player` is playing, and whether these controls have
 * ever had one.
 *
 * `duration` is 0 until the player has a length, and on Android again while a
 * replaced source loads. `hadLength` turns true with the first length and
 * stays: it is what the TV player's button row is drawn for. The row holds
 * the focus while the settings panel is open, so it must not go for a load.
 * When it did, the focus fell to the seek bar, and LEFT and RIGHT pressed in
 * the panel skipped the film.
 *
 * `status` and `currentTime` are only what makes it look again: the player
 * has no event for its length.
 */
export function usePlayerLength(
  player: Pick<VideoPlayer, "duration"> | null | undefined,
  status: unknown,
  currentTime: number,
): { duration: number; hadLength: boolean } {
  // Read from the player at once, so the first render of controls that mount
  // over a loaded source is not one without a length.
  const [duration, setDuration] = useState(() => knownLength(player?.duration));
  const [hadLength, setHadLength] = useState(duration > 0);

  // Looked at on every status change and every time update. The status alone
  // is not enough: one change can come before the player has its length, and
  // the length then stayed 0.
  useEffect(() => {
    // 0 or NaN: the player has nothing to say yet, and what is held stays.
    if (!player || !player.duration) return;
    const length = knownLength(player.duration);
    if (length !== duration) setDuration(length);
  }, [player, status, currentTime, duration]);

  useEffect(() => {
    if (duration > 0) setHadLength(true);
  }, [duration]);

  return { duration, hadLength: hadLength || duration > 0 };
}
