/**
 * Which route group a link from outside the app opens in.
 *
 * Route groups are not part of an address, and the TV and phone groups both
 * have a route for most addresses (`/watch/<id>`, `/media-info/<id>`). The app
 * chooses a group by device only at `/` (`src/app/index.tsx`); a link to a
 * deeper address that arrives while the app is not running never passes
 * through it, and the router takes the first match, which is the phone's. A TV
 * started by `routertv://watch/<id>` showed the phone's player, where the
 * remote does nothing.
 *
 * `withDeviceGroup` names the device's own group in such a link before the
 * router sees it (`src/app/+native-intent.ts`).
 */

export type DeviceRouteGroup = "(tv)" | "(mobile)";

const APP_SCHEME = "routertv";
const DEVICE_GROUPS: readonly string[] = ["(tv)", "(mobile)"];
// Routes at the root of `src/app`, outside both device groups.
const ROOT_ROUTES: readonly string[] = ["login", "pending-approval"];
// A development build is started with `<scheme>://expo-development-client/?url=…`.
const DEV_CLIENT_HOST = "expo-development-client";

/**
 * `link` is what the system handed over: `routertv://watch/1?type=tv`, or a
 * bare path (`/watch/1`). A link of another scheme, the root, a root route and
 * a link that already names this device's group come back unchanged. A link
 * that names the other device's group is moved to this one's.
 */
export function withDeviceGroup(link: string, group: DeviceRouteGroup): string {
  const scheme = link.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (scheme ? scheme[1].toLowerCase() !== APP_SCHEME : !link.startsWith("/")) {
    return link;
  }

  const prefix = scheme ? scheme[0] : "/";
  const rest = scheme ? link.slice(scheme[0].length) : link;
  const cut = rest.search(/[?#]/);
  const path = cut === -1 ? rest : rest.slice(0, cut);
  const query = cut === -1 ? "" : rest.slice(cut);

  const segments = path.split("/").filter(Boolean);
  const first = segments[0];
  if (first === undefined || first === group) return link;

  if (DEVICE_GROUPS.includes(first)) {
    return prefix + [group, ...segments.slice(1)].join("/") + query;
  }
  if (
    /^[(_+]/.test(first) ||
    first === DEV_CLIENT_HOST ||
    ROOT_ROUTES.includes(first)
  ) {
    return link;
  }
  return prefix + [group, "(protected)", ...segments].join("/") + query;
}
