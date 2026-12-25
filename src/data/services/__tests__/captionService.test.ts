// Loading a caption track, and waiting for one the server is still
// generating: what each answer means, and when the wait ends.
const mockTrackGet = jest.fn();
const mockApiGet = jest.fn();
jest.mock("@/src/data/api/axiosClient", () => ({
  ...jest.requireActual("@/src/data/api/axiosClient"),
  getAxiosInstance: () => ({ get: mockTrackGet }),
}));
jest.mock("@/src/data/api/enhancedClient", () => ({
  enhancedApiClient: { get: (...args: unknown[]) => mockApiGet(...args) },
}));

import { ApiError } from "@/src/data/api/axiosClient";
import {
  CAPTION_JOB_MAX_MISSING,
  CAPTION_JOB_POLL_MS,
  CAPTION_JOB_TIMEOUT_MS,
  loadCaptionTrack,
  pollCaptionJob,
} from "@/src/data/services/captionService";
import { CaptionJob } from "@/src/utils/autoCaptions";

const TRACK = "https://files.test/api/captions/track/tv/Show/en/01/03";
const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n";
const stub = (status: string, progressPct: number | null = null) =>
  JSON.stringify({ jobId: "cap-1", status, progressPct, pollUrl: "/x" });

beforeEach(() => {
  mockTrackGet.mockReset();
  mockApiGet.mockReset();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("loadCaptionTrack", () => {
  it("returns the cues of a caption file", async () => {
    mockTrackGet.mockResolvedValue({ status: 200, data: VTT });
    const result = await loadCaptionTrack(TRACK);
    expect(result.kind).toBe("cues");
    expect(result.kind === "cues" && result.cues.map((c) => c.text)).toEqual([
      "Hello",
    ]);
  });

  it("returns the job of a track that is being generated", async () => {
    mockTrackGet.mockResolvedValue({
      status: 202,
      data: stub("running", 0.25),
    });
    expect(await loadCaptionTrack(TRACK)).toEqual({
      kind: "generating",
      job: { jobId: "cap-1", status: "running", progressPct: 0.25 },
    });
  });

  it("knows a job stub by its body when the status does not say so", async () => {
    mockTrackGet.mockResolvedValue({ status: 200, data: stub("queued") });
    expect((await loadCaptionTrack(TRACK)).kind).toBe("generating");
  });

  it("fails on an accepted request that names no job", async () => {
    mockTrackGet.mockResolvedValue({ status: 202, data: "{}" });
    expect(await loadCaptionTrack(TRACK)).toEqual({
      kind: "failed",
      httpStatus: null,
    });
  });

  it("reports the status that refused the request", async () => {
    mockTrackGet.mockRejectedValue(new ApiError(429, { error: "Rate limit" }));
    expect(await loadCaptionTrack(TRACK)).toEqual({
      kind: "failed",
      httpStatus: 429,
    });
    mockTrackGet.mockRejectedValue(new Error("Network Error"));
    expect(await loadCaptionTrack(TRACK)).toEqual({
      kind: "failed",
      httpStatus: null,
    });
  });

  it("asks for an uncached answer only when told to", async () => {
    mockTrackGet.mockResolvedValue({ status: 200, data: VTT });
    await loadCaptionTrack(TRACK);
    expect(mockTrackGet.mock.calls[0][1].headers).not.toHaveProperty(
      "Cache-Control",
    );
    await loadCaptionTrack(TRACK, { fresh: true });
    expect(mockTrackGet.mock.calls[1][1].headers).toMatchObject({
      "Cache-Control": "no-cache",
    });
  });

  it("does not blame the app server for a refused generation", async () => {
    mockTrackGet.mockResolvedValue({ status: 200, data: VTT });
    await loadCaptionTrack(TRACK);
    expect(mockTrackGet.mock.calls[0][1].expectedStatuses).toEqual(
      expect.arrayContaining([429, 503]),
    );
  });
});

describe("pollCaptionJob", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const reading = (status: string, progressPct: number | null = null) => ({
    jobId: "cap-1",
    status,
    progressPct,
    queuePosition: null,
  });
  const turn = () => jest.advanceTimersByTimeAsync(CAPTION_JOB_POLL_MS);

  /** Start a wait and record how it ends. */
  function start(options: Parameters<typeof pollCaptionJob>[1] = {}) {
    const seen: (number | null)[] = [];
    let ended: CaptionJob | undefined;
    pollCaptionJob("cap-1", {
      onProgress: (job) => seen.push(job.progressPct),
      ...options,
    }).then((job) => {
      ended = job;
    });
    return { seen, ended: () => ended };
  }

  it("asks the app server every few seconds and passes the progress on", async () => {
    mockApiGet
      .mockResolvedValueOnce(reading("queued"))
      .mockResolvedValueOnce(reading("running", 0.1))
      .mockResolvedValueOnce(reading("running", 0.6))
      .mockResolvedValueOnce(reading("succeeded", 1));
    const wait = start({ serverId: "default" });

    expect(mockApiGet).not.toHaveBeenCalled();
    await turn();
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(mockApiGet.mock.calls[0][0]).toBe(
      "/api/authenticated/captions/jobs/cap-1?serverId=default",
    );
    await turn();
    await turn();
    expect(wait.seen).toEqual([null, 0.1, 0.6]);
    expect(wait.ended()).toBeUndefined();

    await turn();
    expect(wait.ended()).toMatchObject({ status: "succeeded" });
    await turn();
    expect(mockApiGet).toHaveBeenCalledTimes(4);
  });

  it("leaves the server id out when the track has none", async () => {
    mockApiGet.mockResolvedValue(reading("succeeded"));
    start();
    await turn();
    expect(mockApiGet.mock.calls[0][0]).toBe(
      "/api/authenticated/captions/jobs/cap-1",
    );
  });

  it("ends when the server says the job failed", async () => {
    mockApiGet.mockResolvedValue(reading("failed"));
    const wait = start();
    await turn();
    expect(wait.ended()).toMatchObject({ status: "failed" });
  });

  it("asks again after a request that fails", async () => {
    mockApiGet
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockRejectedValueOnce(new ApiError(502, { error: "unreachable" }))
      .mockResolvedValueOnce({ unexpected: true })
      .mockResolvedValueOnce(reading("succeeded"));
    const wait = start();
    await turn();
    await turn();
    await turn();
    expect(wait.ended()).toBeUndefined();
    await turn();
    expect(wait.ended()).toMatchObject({ status: "succeeded" });
  });

  it("gives up on a job the processor no longer knows", async () => {
    mockApiGet.mockRejectedValue(new ApiError(404, { error: "Not found" }));
    const wait = start();
    for (let i = 1; i < CAPTION_JOB_MAX_MISSING; i++) {
      await turn();
      expect(wait.ended()).toBeUndefined();
    }
    await turn();
    expect(wait.ended()).toMatchObject({ status: "failed" });
    expect(mockApiGet).toHaveBeenCalledTimes(CAPTION_JOB_MAX_MISSING);
  });

  it("counts only unknown-job answers in a row", async () => {
    const missing = new ApiError(404, { error: "Not found" });
    mockApiGet
      .mockRejectedValueOnce(missing)
      .mockRejectedValueOnce(missing)
      .mockResolvedValueOnce(reading("running", 0.5))
      .mockRejectedValueOnce(missing)
      .mockRejectedValueOnce(missing)
      .mockResolvedValueOnce(reading("succeeded"));
    const wait = start();
    for (let i = 0; i < 6; i++) await turn();
    expect(wait.ended()).toMatchObject({ status: "succeeded" });
  });

  it("gives up after the time limit", async () => {
    mockApiGet.mockResolvedValue(reading("running", 0.2));
    const wait = start();
    await jest.advanceTimersByTimeAsync(
      CAPTION_JOB_TIMEOUT_MS - CAPTION_JOB_POLL_MS,
    );
    expect(wait.ended()).toBeUndefined();
    await turn();
    expect(wait.ended()).toMatchObject({ status: "failed" });
    const asked = mockApiGet.mock.calls.length;
    await turn();
    expect(mockApiGet).toHaveBeenCalledTimes(asked);
  });

  it("finds a finished job on waking after the time limit", async () => {
    mockApiGet
      .mockResolvedValueOnce(reading("running", 0.2))
      .mockResolvedValueOnce(reading("succeeded"));
    const wait = start();
    await turn();
    // The app slept: the clock moved on, the timers did not run.
    jest.setSystemTime(Date.now() + 2 * CAPTION_JOB_TIMEOUT_MS);
    await turn();
    expect(wait.ended()).toMatchObject({ status: "succeeded" });
  });

  it("stops at once when the wait is cancelled", async () => {
    mockApiGet.mockResolvedValue(reading("running", 0.2));
    const controller = new AbortController();
    const wait = start({ signal: controller.signal });
    await turn();
    expect(mockApiGet).toHaveBeenCalledTimes(1);

    controller.abort();
    await jest.advanceTimersByTimeAsync(0);
    expect(wait.ended()).toMatchObject({ status: "failed" });
    await turn();
    await turn();
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(wait.seen).toEqual([0.2]);
  });
});
