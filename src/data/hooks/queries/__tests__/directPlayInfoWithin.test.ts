// The verdict lookup the TV's in-place episode switch uses: bounded, through
// the query cache under the hook's key.
import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/src/data/api/enhancedClient";
import {
  DirectInfoPendingError,
  directPlayInfoWithin,
  fetchDirectPlayInfo,
} from "@/src/data/hooks/queries/useDirectPlayInfo";
import { queryKeys } from "@/src/data/query/queryKeys";
import { contentService } from "@/src/data/services/contentService";
import {
  DirectPlayInfo,
  NO_DIRECT_PLAY_INFO,
} from "@/src/data/types/directPlay.types";

jest.mock("@/src/data/services/contentService", () => ({
  contentService: { getDirectPlayInfo: jest.fn() },
}));

const request = contentService.getDirectPlayInfo as jest.Mock;

const PARAMS = { mediaType: "tv", mediaId: "abc", season: 1, episode: 3 };
const KEY = queryKeys.directPlayInfo(PARAMS);
const VERDICT: DirectPlayInfo = {
  hls: {
    offered: true,
    videoRange: "PQ",
    supplementalCodecs: "dvh1.08.06/db1p",
  },
  file: { available: false },
  original: { audio: [] },
};

describe("directPlayInfoWithin", () => {
  let queryClient: QueryClient;
  beforeEach(() => {
    queryClient = new QueryClient();
    request.mockReset();
  });
  afterEach(() => {
    queryClient.clear();
    jest.useRealTimers();
  });

  it("returns the cached verdict without asking again", async () => {
    queryClient.setQueryData(KEY, VERDICT);
    await expect(directPlayInfoWithin(queryClient, PARAMS, 2000)).resolves.toBe(
      VERDICT,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("returns a verdict that answers in time and leaves it in the cache", async () => {
    request.mockResolvedValue(VERDICT);
    await expect(
      directPlayInfoWithin(queryClient, PARAMS, 2000),
    ).resolves.toEqual(VERDICT);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(PARAMS);
    expect(queryClient.getQueryData(KEY)).toEqual(VERDICT);
  });

  it("gives up after the wait, and the late answer still reaches the cache", async () => {
    jest.useFakeTimers();
    request.mockImplementation(
      () =>
        new Promise<DirectPlayInfo>((resolve) =>
          setTimeout(() => resolve(VERDICT), 5000),
        ),
    );
    const answer = directPlayInfoWithin(queryClient, PARAMS, 2000);
    await jest.advanceTimersByTimeAsync(2000);
    await expect(answer).resolves.toBeUndefined();
    expect(queryClient.getQueryData(KEY)).toBeUndefined();

    await jest.advanceTimersByTimeAsync(3000);
    expect(queryClient.getQueryData(KEY)).toEqual(VERDICT);
  });

  it("reads a pending verdict and a failed request as no verdict", async () => {
    request.mockRejectedValue(new ApiError(504, null, "pending", 30_000));
    await expect(
      directPlayInfoWithin(queryClient, PARAMS, 2000),
    ).resolves.toBeUndefined();

    request.mockRejectedValue(new ApiError(500, null));
    await expect(
      directPlayInfoWithin(queryClient, PARAMS, 2000),
    ).resolves.toBeUndefined();
    expect(queryClient.getQueryData(KEY)).toBeUndefined();
  });
});

describe("fetchDirectPlayInfo", () => {
  beforeEach(() => request.mockReset());

  it("reads a missing endpoint as nothing offered", async () => {
    request.mockRejectedValue(new ApiError(404, null));
    await expect(fetchDirectPlayInfo(PARAMS)).resolves.toBe(
      NO_DIRECT_PLAY_INFO,
    );
  });

  it("says pending, with the server's interval, while the verdict is derived", async () => {
    request.mockRejectedValue(new ApiError(504, null, "pending", 30_000));
    await expect(fetchDirectPlayInfo(PARAMS)).rejects.toMatchObject({
      name: "DirectInfoPendingError",
      retryAfterMs: 30_000,
    });
    await expect(fetchDirectPlayInfo(PARAMS)).rejects.toBeInstanceOf(
      DirectInfoPendingError,
    );
  });

  it("passes a real failure through", async () => {
    const failure = new ApiError(500, null);
    request.mockRejectedValue(failure);
    await expect(fetchDirectPlayInfo(PARAMS)).rejects.toBe(failure);
  });
});
