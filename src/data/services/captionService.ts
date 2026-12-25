import { ApiError, getAxiosInstance } from "@/src/data/api/axiosClient";
import { API_ENDPOINTS } from "@/src/data/api/endpoints";
import { enhancedApiClient } from "@/src/data/api/enhancedClient";
import { CaptionJob, parseCaptionJob } from "@/src/utils/autoCaptions";
import {
  CaptionCue,
  captionMarkupCensus,
  parseCaptionCues,
} from "@/src/utils/captionCues";

/** What a GET on a caption track's URL came back with. */
export type CaptionLoadResult =
  | { kind: "cues"; cues: CaptionCue[] }
  /** No file yet: the server is generating it (docs/auto-captions-client-architecture.md). */
  | { kind: "generating"; job: CaptionJob }
  /** `httpStatus` is null when there was no answer, or one this cannot use. */
  | { kind: "failed"; httpStatus: number | null };

// Answers that belong to this caption track, not to the app server's health:
// the URL is a file server's or the media processor's, and a refused
// generation (429, 503) is a normal outcome the caption row reports.
const CAPTION_EXPECTED_STATUSES = [404, 429, 500, 502, 503, 504];

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
};

/**
 * Load a caption track through the app's authenticated client.
 *
 * The subtitle library the player used to render through fetched the URL
 * with its own bare axios (no token, no catch), so a request that needed the
 * session failed as an uncaught promise and no captions ever showed.
 *
 * A track the server has not generated yet answers 202 with a job stub in
 * place of a file, and that same GET starts the job. This returns the job;
 * the caller waits for it with pollCaptionJob and then calls this again with
 * `fresh`, which asks for an uncached answer so the second call cannot be
 * handed the first one's stub.
 *
 * Never rejects: a failure is a result, with its reason in the log.
 */
export async function loadCaptionTrack(
  url: string,
  options: { signal?: AbortSignal; fresh?: boolean } = {},
): Promise<CaptionLoadResult> {
  const { signal, fresh = false } = options;
  try {
    const response = await getAxiosInstance().get<string>(url, {
      responseType: "text",
      // Keep the body as text: the client parses JSON by default and would
      // hand back whatever a VTT file happened to look like to it.
      transformResponse: [(data) => data],
      headers: {
        Accept: "text/vtt, text/plain, */*",
        ...(fresh ? NO_CACHE_HEADERS : null),
      },
      expectedStatuses: CAPTION_EXPECTED_STATUSES,
      signal,
    });
    if (typeof response.data !== "string") {
      console.warn(
        "[CaptionService] Unexpected caption body",
        typeof response.data,
      );
      return { kind: "failed", httpStatus: null };
    }
    // The status says "generating"; the body is checked as well so a job stub
    // is never read as a caption file with no cues in it.
    const job = parseCaptionJob(response.data);
    if (job) {
      console.log(
        `[CaptionService] Generating ${url.split("?")[0]}: job ${job.jobId} is ${job.status}`,
      );
      return { kind: "generating", job };
    }
    if (response.status === 202) {
      console.warn("[CaptionService] Generation accepted without a job id");
      return { kind: "failed", httpStatus: null };
    }
    const cues = parseCaptionCues(response.data);
    console.log(
      `[CaptionService] ${cues.length} cues from ${url.split("?")[0]}`,
    );
    if (__DEV__) {
      // Which inline markup real files use (dev builds only): the parser
      // styles <i>/<b>/<u>/<font>/<c.colour>/{\i1}; anything else listed
      // here is a candidate for support.
      const census = captionMarkupCensus(response.data);
      console.log(
        `[CaptionService] markup seen (${census.length}): ${census.join(" ") || "none"}`,
      );
    }
    return { kind: "cues", cues };
  } catch (error) {
    if (!signal?.aborted) {
      console.warn("[CaptionService] Caption load failed:", error);
    }
    return {
      kind: "failed",
      httpStatus: error instanceof ApiError ? error.status : null,
    };
  }
}

/** How often a generation job is asked about. */
export const CAPTION_JOB_POLL_MS = 3000;
/** The longest a job is waited for: the generator's worst case on a long episode. */
export const CAPTION_JOB_TIMEOUT_MS = 15 * 60 * 1000;
/** "No such job" answers in a row before the wait gives up. */
export const CAPTION_JOB_MAX_MISSING = 3;

/**
 * One reading of a job's state from the app server, which asks the media
 * processor. "missing" when the processor does not know the job, null when
 * there was no usable answer this time.
 */
async function fetchCaptionJob(
  jobId: string,
  serverId: string | undefined,
  signal: AbortSignal | undefined,
): Promise<CaptionJob | "missing" | null> {
  const query = serverId ? `?serverId=${encodeURIComponent(serverId)}` : "";
  try {
    const data = await enhancedApiClient.get<unknown>(
      `${API_ENDPOINTS.CONTENT.CAPTION_JOBS}/${encodeURIComponent(jobId)}${query}`,
      {
        headers: NO_CACHE_HEADERS,
        // The processor being away is this job's problem. The app polls on
        // its own schedule, which is not evidence of an app server outage.
        expectedStatuses: [404, 502, 503, 504],
        signal,
      },
    );
    return parseCaptionJob(data);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return "missing";
    return null;
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });

/**
 * Wait for a generation job to end, asking every CAPTION_JOB_POLL_MS.
 *
 * Resolves with the job as "succeeded" or "failed". A job is failed here when
 * the server says so, when it is not heard of CAPTION_JOB_MAX_MISSING times
 * running (the processor restarted and lost it), when CAPTION_JOB_TIMEOUT_MS
 * has passed, or when `signal` aborts. A request that fails for any other
 * reason is asked again on the next turn.
 *
 * The time limit is checked after a reading, never before one: an app that
 * slept through the limit still asks once on waking and finds a finished job.
 */
export async function pollCaptionJob(
  jobId: string,
  options: {
    serverId?: string;
    signal?: AbortSignal;
    onProgress?: (job: CaptionJob) => void;
  } = {},
): Promise<CaptionJob> {
  const { serverId, signal, onProgress } = options;
  const failed = (): CaptionJob => ({
    jobId,
    status: "failed",
    progressPct: null,
  });
  const startedAt = Date.now();
  let missing = 0;

  for (;;) {
    await sleep(CAPTION_JOB_POLL_MS, signal);
    if (signal?.aborted) return failed();
    const reading = await fetchCaptionJob(jobId, serverId, signal);
    if (signal?.aborted) return failed();

    if (reading === "missing") {
      missing += 1;
      if (missing >= CAPTION_JOB_MAX_MISSING) {
        console.warn(`[CaptionService] Job ${jobId} is not known any more`);
        return failed();
      }
    } else if (reading) {
      missing = 0;
      if (reading.status === "succeeded" || reading.status === "failed") {
        console.log(`[CaptionService] Job ${jobId} ${reading.status}`);
        return reading;
      }
      onProgress?.(reading);
    }

    if (Date.now() - startedAt >= CAPTION_JOB_TIMEOUT_MS) {
      console.warn(`[CaptionService] Gave up waiting for job ${jobId}`);
      return failed();
    }
  }
}
