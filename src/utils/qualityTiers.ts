// Display facts and per-platform tier options for the delivery-tiers contract
// (FRONTEND_PLAYBACK_REQUIREMENTS.md §3-§6, §11). The server's enriched
// verdict fields (badgeLabel/reasonCopy) are the primary source; the pure
// functions here are the client-side fallback so a thin proxy still renders
// correctly. Source policy itself (which tier maps to which URL) is inherently
// app-local and lives here.
//
// Four tiers:
//   auto        `?direct=1` master — ABR across the ladder AND the Original
//               rung when it is offered. The default. On Android a Dolby
//               Vision Original this device cannot show is left out: the
//               default master instead (videoRange.autoWithholdsOriginal).
//   original    `?direct=only` master — the Original rung pinned (one
//               variant, nothing to adapt to), server-picked audio. No ABR.
//   directplay  `/file` — the untouched container, every original track,
//               Android only, subject to the device-side vetoes below.
//   transcode   default master — the ladder only. The opt-out.
//
// Both pinned tiers are also vetoed on Android when the device's decoder,
// asked about the file's exact codec, size and frame rate (verdict fields
// width/height/frameRate/videoCodecs, DeviceDecodeCapabilities), says no.
// The ABR tiers carry a `range` (pq|sdr) when the device negotiated one.
import { DirectPlayInfo } from "@/src/data/types/directPlay.types";
import { PlatformClass } from "@/src/utils/deviceInfo";
import {
  StreamVideoRange,
  fileURL,
  stripDirectParam,
  withDirectOnlyParam,
  withDirectParam,
  withRangeParam,
} from "@/src/utils/streamUrls";
import type { VideoFormatSupport } from "@/src/utils/videoDiagnostics";
import { deviceCannotDecodeCopy, videoFormatOf } from "@/src/utils/videoFormat";

function isApple(platformClass: PlatformClass): boolean {
  return platformClass === "apple-tv" || platformClass === "ios";
}

function isAndroid(platformClass: PlatformClass): boolean {
  return platformClass === "android" || platformClass === "android-tv";
}

/**
 * What the device's decoders advertise, from the native probe. Every field
 * is optional: an unprobed or unpatched runtime resolves as "unknown", and
 * the policy below only withholds on facts it actually has (plus one
 * conservative rule for Dolby Vision profile 7).
 */
export interface DeviceDecodeCapabilities {
  /** Dolby Vision profile numbers the decoders advertise; null = unknown. */
  dolbyVisionProfiles?: number[] | null;
  /**
   * The decoder's answer for the raw file's video format and for the
   * Original rung's (videoFormatOf → probeVideoFormatSupport). undefined =
   * not asked yet; "unknown" = could not be asked. Only "unsupported" (no
   * decoder at all) and "exceeds" (a decoder, but not for this profile,
   * size or rate) withhold a tier: the device's own word on the exact file,
   * never a rule keyed on a codec name.
   */
  fileVideoSupport?: VideoFormatSupport;
  originalVideoSupport?: VideoFormatSupport;
}

function isDecoderRefusal(support: VideoFormatSupport | undefined): boolean {
  return support === "unsupported" || support === "exceeds";
}

// ExoPlayer's MP4 extractor materializes the whole sample table on the Java
// heap: ~24 bytes per sample across its arrays. Against a 512 MB largeHeap
// with ~250 MB of app baseline, 10 M samples (~240 MB) is where a 3.5 h
// TrueHD remux (~16 M samples) already dies with OutOfMemoryError.
const MP4_SAMPLE_BUDGET = 10_000_000;
const MP4_FAMILY = new Set(["mp4", "m4v", "mov", "3gp"]);

/**
 * Why the raw-file tier must not be opened on this device even though the
 * server serves it — a device-side veto over `file.available`. Null when
 * nothing known forbids it. Android only: Apple never gets the tier
 * (AVFoundation cannot play the containers) and neither does web.
 */
export function fileTierWithholdReason(
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): string | null {
  if (!isAndroid(platformClass)) return null;
  const file = info?.file;
  if (!file?.available) return null;

  // The device asked about this exact file said no. Without a decoder media3
  // plays the audio over a black screen and raises nothing, so this is the
  // one veto that matters most; "exceeds" ends in an error or a slideshow.
  if (isDecoderRefusal(caps?.fileVideoSupport)) {
    const spec = videoFormatOf(info).file;
    return spec
      ? deviceCannotDecodeCopy(spec)
      : "This device can't decode this file's video.";
  }

  const dvProfile = file.dvProfile;
  if (typeof dvProfile === "number") {
    const advertised = caps?.dolbyVisionProfiles;
    // Unprobed: no Android decoder in the field advertises profile 7 (the
    // enhancement layer is dropped by the extractor anyway), so withhold it
    // without waiting for a probe; other profiles need a real mismatch.
    const unsupported = advertised
      ? !advertised.includes(dvProfile)
      : dvProfile === 7;
    if (unsupported) {
      return `This device doesn't support Direct Play for Dolby Vision profile ${dvProfile}.`;
    }
  }

  if (MP4_FAMILY.has((file.container ?? "").toLowerCase())) {
    if (typeof file.sampleCount === "number") {
      if (file.sampleCount > MP4_SAMPLE_BUDGET) {
        return "This file's index is too large for this device to direct-play.";
      }
    } else if (
      (file.audioCodecs ?? []).some((codec) => /truehd|mlp/i.test(codec))
    ) {
      // No sample count from the server: TrueHD (~1,200 access units per
      // second) is the one codec that reliably blows the budget on its own.
      return "TrueHD audio in an MP4 needs more memory than this device has for direct play.";
    }
  }

  return null;
}

/** Whether Android may open the raw file: served by the server AND not vetoed here. */
export function directPlayUsable(
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): boolean {
  return (
    isAndroid(platformClass) &&
    !!info?.file?.available &&
    fileTierWithholdReason(info, platformClass, caps) === null
  );
}

/**
 * Whether the pinned-Original master can be requested: the verdict offers
 * the copy rung AND comes from a server that knows `?direct=only`. The
 * `original` block shipped in the same deploy as the mode, so its presence
 * is the marker; an older server handed `?direct=only` would serve some
 * other master while the app believed it was on Original.
 */
export function pinnedOriginalSupported(
  info: DirectPlayInfo | null | undefined,
): boolean {
  return !!info?.hls?.offered && info.original !== undefined;
}

/**
 * Why the pinned-Original master must not be opened on this device even
 * though the server offers it: the copy rung is the source video
 * re-packaged, so a decoder that refuses the raw file refuses it too, and
 * `?direct=only` pins that one variant with nothing to fall back to. Null
 * when nothing known forbids it. Android only, like the file-tier veto.
 */
export function originalWithholdReason(
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): string | null {
  if (!isAndroid(platformClass)) return null;
  if (!pinnedOriginalSupported(info)) return null;
  if (!isDecoderRefusal(caps?.originalVideoSupport)) return null;
  const spec = videoFormatOf(info).original;
  return spec
    ? deviceCannotDecodeCopy(spec)
    : "This device can't decode the original video.";
}

/** Whether the pinned-Original master can be opened: offered AND not vetoed here. */
export function originalUsable(
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): boolean {
  return (
    pinnedOriginalSupported(info) &&
    originalWithholdReason(info, platformClass, caps) === null
  );
}

export type QualityTierId = "auto" | "original" | "directplay" | "transcode";

export interface QualityTierOption {
  id: QualityTierId;
  label: string;
  /** One line under the label naming the mechanism, in plain words. */
  description?: string;
  /** Set when the tier is shown but not selectable — replaces the description. */
  unavailableReason?: string;
}

const TIER_LABEL: Record<QualityTierId, string> = {
  auto: "Auto",
  original: "Original",
  directplay: "Direct Play",
  transcode: "Transcoded only",
};

// In a viewer's words: what the choice gives them, not how it is delivered.
const TIER_DESCRIPTION: Record<QualityTierId, string> = {
  auto: "Automatically adjusts quality to your connection.",
  original: "Keeps original video quality with server-selected audio.",
  directplay: "Plays the original file with all available audio tracks.",
  transcode: "Uses converted video for improved compatibility.",
};

function row(id: QualityTierId, unavailableReason?: string): QualityTierOption {
  return unavailableReason
    ? { id, label: TIER_LABEL[id], unavailableReason }
    : { id, label: TIER_LABEL[id], description: TIER_DESCRIPTION[id] };
}

/**
 * §4's badge mapping over the raw verdict. Fallback for a missing enriched
 * `badgeLabel` — never call this to override a server-provided label.
 */
export function deriveOriginalLabel(info: DirectPlayInfo): string {
  if (info.hls?.supplementalCodecs) return "Original (Dolby Vision)";
  if (info.hls?.videoRange === "PQ") return "Original (HDR10)";
  return "Original";
}

/**
 * The "Original (…)" label for a title that offers Original, or null when it
 * has no Original to advertise.
 */
export function badgeLabel(
  info: DirectPlayInfo | null | undefined,
): string | null {
  // Optional-chain hls too: a misrouted proxy response (HTML error page
  // parsed as data) must render as "no badge", never throw mid-playback.
  if (!info?.hls?.offered) return null;
  return info.badgeLabel ?? deriveOriginalLabel(info);
}

/**
 * §3's reason table in native-app copy. Returns null for `disabled` (hide the
 * Original option entirely — server feature off) and for no reason at all.
 */
export function reasonToUserCopy(reason: string | undefined): string | null {
  switch (reason) {
    case undefined:
    case "disabled":
      return null;
    case "open-gop-avc":
      return "This file's format can't stream reliably without processing. Playing in high-quality transcode.";
    case "segment-floor":
    case "segment-budget":
      return "This file's structure exceeds streaming limits.";
    case "unscannable":
      return "The original stream couldn't be analyzed.";
    case "ineligible-source":
    case "unmappable-codec":
      return "This format can't be streamed unmodified.";
    case "codec-unsupported":
      // The copy rung handles only codecs it can express in HLS; this one
      // (AV1, say) is not among them. Distinct from a structural refusal.
      return "This file's video codec can't be streamed unmodified.";
    case "poisoned":
      return "Original streaming was disabled for this title after a playback fault.";
    default:
      return "Original streaming isn't available for this title.";
  }
}

function resolveReasonCopy(info: DirectPlayInfo): string | null {
  return info.reasonCopy ?? reasonToUserCopy(info.hls?.reason);
}

/**
 * Whether a tier can actually be opened for this title on this device. Auto
 * and Transcoded only always can; the pinned tiers need the verdict.
 */
export function tierUsable(
  tier: QualityTierId,
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): boolean {
  if (platformClass === "web") return tier === "auto";
  switch (tier) {
    case "original":
      return originalUsable(info, platformClass, caps);
    case "directplay":
      return directPlayUsable(info, platformClass, caps);
    default:
      return true;
  }
}

/**
 * The quality-menu rows for a platform given the current verdict (null while
 * the verdict is still loading). Auto and Transcoded only are always valid;
 * the pinned rows appear once the verdict is known — the menu grows when it
 * lands (the controls use sticky gating for exactly this) — and stay visible
 * with the reason when this title or this device rules them out.
 */
/**
 * The media payload's `playbackSource` value that means the server is
 * serving the raw file because the transcoder cannot take this title. Older
 * servers omit the field; any other value is treated as a JIT master.
 */
export const RAW_PLAYBACK_SOURCE = "raw";

export function resolveAvailableTiers(
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
  playbackSource?: string | null,
): QualityTierOption[] {
  // Web builds only ever get the ladder: raw /file in a browser <video> is
  // exactly what §6 forbids, and nothing pins a variant there.
  if (platformClass === "web") return [row("auto")];

  const tiers: QualityTierOption[] = [row("auto")];
  if (info) {
    if (pinnedOriginalSupported(info)) {
      // Offered by the server; a device veto keeps the row, greyed, with
      // the reason, exactly like the Direct Play row below.
      tiers.push(
        row(
          "original",
          originalWithholdReason(info, platformClass, caps) ?? undefined,
        ),
      );
    } else if (
      !info.hls?.offered &&
      info.hls?.reason !== undefined &&
      info.hls.reason !== "disabled"
    ) {
      // A concrete withhold reason means the feature exists and this title
      // is gated — show the row with the explanation. No reason at all (the
      // 404 sentinel from a pre-deploy server, or `disabled`) means §10's
      // "the menu simply lacks Original". Offered by a server without the
      // pinned mode is treated the same way.
      tiers.push(
        row(
          "original",
          resolveReasonCopy(info) ?? "Original isn't available for this title.",
        ),
      );
    } else if (
      !info.hls?.offered &&
      info.hls?.reason === undefined &&
      playbackSource === RAW_PLAYBACK_SOURCE
    ) {
      // direct-info answered 404 for a title the server is serving raw:
      // there is no verdict to fetch because there is no transcoder output.
      // Say so rather than showing a menu that silently lacks Original.
      tiers.push(row("original", "Original unavailable — raw file served."));
    }

    if (isAndroid(platformClass) && info.file?.available) {
      const withhold = fileTierWithholdReason(info, platformClass, caps);
      // Served but vetoed by this device: keep the row so the viewer learns
      // why instead of watching it fail into a lower tier.
      tiers.push(row("directplay", withhold ?? undefined));
    }
  }
  tiers.push(row("transcode"));
  return tiers;
}

/**
 * The player-source URL for a tier, given the canonical master URL the API
 * delivered. A pinned tier the title or device cannot take resolves to the
 * next tier that behaves closest to it, never to a URL that lies about what
 * it plays. `autoOriginal: false` leaves the Original rung out of Auto.
 */
export function resolveTierSourceURL(
  masterURL: string,
  tier: QualityTierId,
  info: DirectPlayInfo | null | undefined,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
  range?: StreamVideoRange | null,
  autoOriginal: boolean = true,
): string {
  // Defensive: the default master must never carry a stray `direct` param,
  // whatever the API delivered.
  if (platformClass === "web") return stripDirectParam(masterURL);
  if (tier === "transcode") {
    return withRange(stripDirectParam(masterURL), range, platformClass);
  }
  if (tier === "directplay" && directPlayUsable(info, platformClass, caps)) {
    return fileURL(masterURL) ?? masterURL;
  }
  if (tier === "original" && originalUsable(info, platformClass, caps)) {
    return withDirectOnlyParam(masterURL);
  }
  // Auto — and any pinned tier this title cannot take: the ?direct=1 master
  // is the ladder plus the Original rung when offered, identical to the
  // default master otherwise.
  const autoURL = autoOriginal
    ? withDirectParam(masterURL)
    : stripDirectParam(masterURL);
  return withRange(autoURL, range, platformClass);
}

// The ABR masters carry the range the device negotiated (Android only in
// this pass; Apple keeps the mixed master). The pinned tiers never do.
function withRange(
  url: string,
  range: StreamVideoRange | null | undefined,
  platformClass: PlatformClass,
): string {
  if (!range || !isAndroid(platformClass)) return url;
  return withRangeParam(url, range);
}

/**
 * The tier a playback session should open with: the stored preference
 * (remembered-per-title, else global default), demoted to the nearest tier
 * that works when the preferred one is unavailable (verdict withholds it,
 * device vetoes it, or no verdict at all) or when the cellular data-saver is
 * active. The stored preference itself is never rewritten by demotion.
 */
export function resolveInitialTier(
  storedTier: QualityTierId,
  info: DirectPlayInfo | null | undefined,
  dataSaverActive: boolean,
  platformClass: PlatformClass,
  caps?: DeviceDecodeCapabilities | null,
): QualityTierId {
  if (platformClass === "web") return "auto";
  if (dataSaverActive) return "transcode";
  switch (storedTier) {
    case "transcode":
      return "transcode";
    case "directplay":
      if (directPlayUsable(info, platformClass, caps)) return "directplay";
      return originalUsable(info, platformClass, caps) ? "original" : "auto";
    case "original":
      return originalUsable(info, platformClass, caps) ? "original" : "auto";
    default:
      return "auto";
  }
}

/**
 * The next tier down when the current one fails to play — the §8 descent
 * target. The chain ends on the ladder: descending "to Auto" after the
 * Original rung failed would let ABR climb straight back into it.
 *   directplay → original (memory and audio failures are rescued there)
 *              → transcode when this title has no pinned Original
 *   original   → transcode
 *   auto       → transcode
 *   transcode  → nothing
 */
export function descentTierFor(
  tier: QualityTierId,
  platformClass: PlatformClass,
  info?: DirectPlayInfo | null,
  caps?: DeviceDecodeCapabilities | null,
): QualityTierId | null {
  if (platformClass === "web") return null;
  switch (tier) {
    case "directplay":
      // A device that cannot decode the file cannot decode its copy rung
      // either, so that descent skips straight to the ladder.
      return originalUsable(info, platformClass, caps)
        ? "original"
        : "transcode";
    case "original":
    case "auto":
      return "transcode";
    default:
      return null;
  }
}

export interface QualityPreferenceOption {
  id: QualityTierId;
  label: string;
  description: string;
}

/** The global-default choices a settings screen offers, per platform. */
export function globalDefaultOptions(
  platformClass: PlatformClass,
): QualityPreferenceOption[] {
  const option = (id: QualityTierId): QualityPreferenceOption => ({
    id,
    label: TIER_LABEL[id],
    description: TIER_DESCRIPTION[id],
  });
  if (platformClass === "web") return [option("auto")];
  if (isApple(platformClass)) {
    return [option("auto"), option("original"), option("transcode")];
  }
  return [
    option("auto"),
    option("original"),
    option("directplay"),
    option("transcode"),
  ];
}

/** The subset of expo-video's VideoTrack the badge needs. */
export interface ActiveVideoTrackFacts {
  size?: { width: number; height: number } | null;
  videoRange?: string | null;
  bitrate?: number | null;
  averageBitrate?: number | null;
  peakBitrate?: number | null;
}

export interface ActiveQualityInput {
  tier: QualityTierId;
  info: DirectPlayInfo | null | undefined;
  platformClass: PlatformClass;
  /** What the player is rendering now; null until it reports a track. */
  videoTrack: ActiveVideoTrackFacts | null | undefined;
  isSwitching?: boolean;
  /**
   * False when Auto's source leaves the Original copy rung out (see
   * `autoWithholdsOriginal`): nothing on that master is the Original, so the
   * badge never claims it. Defaults to true.
   */
  originalInSource?: boolean;
}

// Widths, not heights: a letterboxed 2.39:1 encode of a 4K source is
// 3840×1608 and still 4K.
/** "4K", "1080p", "720p", else the height: by width, as a letterboxed film is. */
export function resolutionClass(
  size: ActiveVideoTrackFacts["size"],
): string | null {
  const width = size?.width ?? 0;
  if (width >= 3200) return "4K";
  if (width >= 1800) return "1080p";
  if (width >= 1200) return "720p";
  if (width > 0) return `${size?.height ?? 0}p`;
  return null;
}

function rangeClass(range: string | null | undefined): string | null {
  const r = (range ?? "").toLowerCase();
  if (r === "pq" || r === "hlg") return "HDR";
  return null;
}

function within(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= b * tolerance;
}

/**
 * Whether the rendered track is the Original copy rung of a `?direct=1`
 * master, judged by matching the rung's declared bandwidth. ABR picks the
 * rung itself, so this is the only way to know.
 */
function isOriginalRung(
  info: DirectPlayInfo | null | undefined,
  track: ActiveVideoTrackFacts,
): boolean {
  if (!info?.hls?.offered) return false;
  const declared = info.hls.bandwidth;
  const declaredAverage = info.hls.averageBandwidth;
  // The peak decides whenever the player reports one. The transcoder caps
  // its top rung at the source's own average bitrate, so for a source below
  // the ladder's target the transcode and the copy rung declare the same
  // average and only their peaks differ (Widow's Bay S1E2: 14.75 Mbps
  // average on both, peaks of 22.1 and 24.5 Mbps).
  if (declared && track.peakBitrate) {
    return within(track.peakBitrate, declared, 0.02);
  }
  // Without a peak field, expo-video's deprecated `bitrate` is the average
  // whenever one is known, so try it against both declared figures.
  const peak = track.bitrate;
  if (declared && peak && within(peak, declared, 0.02)) return true;
  return !!(
    declaredAverage &&
    track.averageBitrate &&
    within(track.averageBitrate, declaredAverage, 0.02)
  );
}

/**
 * The badge in the player chrome: what is playing NOW, never what the title
 * merely offers. "Original (…)" / "Direct Play (…)" only when original bytes
 * are on screen — the pinned tiers, or Auto sitting on the copy rung
 * (recognised by bandwidth, and only on a source that carries the rung).
 * Everything else names the tier and the rendered resolution and range.
 */
export function describeActiveQuality(
  input: ActiveQualityInput,
): string | null {
  const { tier, info, platformClass, videoTrack, isSwitching } = input;
  const originalInSource = input.originalInSource ?? true;
  if (isSwitching) return "Switching…";

  const detail = [
    resolutionClass(videoTrack?.size),
    rangeClass(videoTrack?.videoRange),
  ]
    .filter((part): part is string => !!part)
    .join(" · ");
  const withDetail = (label: string) =>
    detail ? `${label} · ${detail}` : label;
  const original = badgeLabel(info) ?? "Original";

  if (platformClass === "web") return withDetail("Auto");
  if (tier === "directplay")
    return original.replace(/^Original/, "Direct Play");
  if (tier === "original") return original;
  if (tier === "transcode") return withDetail("Transcode");
  if (originalInSource && videoTrack && isOriginalRung(info, videoTrack)) {
    return original;
  }
  return withDetail("Auto");
}
