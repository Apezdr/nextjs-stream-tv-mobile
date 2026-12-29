import { withDeviceGroup } from "@/src/utils/deepLinkGroup";
import { getDeviceType } from "@/src/utils/deviceInfo";

/**
 * Every link that reaches the app from outside passes through here before the
 * router reads it (expo-router's native intent hook). It opens the link in
 * this device's route group: see `src/utils/deepLinkGroup.ts`.
 */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  try {
    return withDeviceGroup(
      path,
      getDeviceType() === "tv" ? "(tv)" : "(mobile)",
    );
  } catch {
    // Never throw here: the router would have nothing to open.
    return path;
  }
}
