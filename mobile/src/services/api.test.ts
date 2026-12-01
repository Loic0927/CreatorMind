import {
  deleteTikTokTrackedPost,
  deleteTrackedPost,
  disconnectTikTok,
  getTikTokConnection,
  getTikTokMedia,
  getTikTokTrackedPost,
  getTikTokTrackedPosts,
  refreshTikTokTrackedPost,
  trackTikTokPost,
} from "./api";

jest.mock("expo-linking", () => ({ createURL: jest.fn(), parse: jest.fn() }));
jest.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: jest.fn(), openAuthSessionAsync: jest.fn() }));

const fetchMock = jest.fn();

beforeAll(() => {
  globalThis.fetch = fetchMock;
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) });
});

describe("TikTok API client", () => {
  it("loads the TikTok connection", async () => {
    await getTikTokConnection("token");
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/tiktok/connection"), expect.any(Object));
  });

  it("loads available and tracked TikTok posts", async () => {
    await getTikTokMedia("token");
    await getTikTokTrackedPosts("token");

    expect(fetchMock.mock.calls[0][0]).toEqual(expect.stringContaining("/api/tiktok/media"));
    expect(fetchMock.mock.calls[1][0]).toEqual(expect.stringContaining("/api/tiktok/tracked"));
  });

  it("loads one encoded tracked TikTok post", async () => {
    await getTikTokTrackedPost("token", "tracked/post");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/tiktok/tracked/tracked%2Fpost"),
      expect.any(Object),
    );
  });

  it("tracks a TikTok video with the backend payload shape", async () => {
    await trackTikTokPost("token", "video-id");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/tiktok/tracked"),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ video_id: "video-id" }) }),
    );
  });

  it("refreshes a tracked TikTok post", async () => {
    await refreshTikTokTrackedPost("token", "tracked-id");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/tiktok/tracked/tracked-id/refresh"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("disconnects TikTok", async () => {
    await disconnectTikTok("token");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/tiktok/connection"),
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("removes encoded Instagram and TikTok tracked posts", async () => {
    await deleteTrackedPost("token", "instagram/tracked");
    await deleteTikTokTrackedPost("token", "tiktok/tracked");

    expect(fetchMock.mock.calls[0][0]).toEqual(expect.stringContaining("/tracked-posts/instagram%2Ftracked"));
    expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ method: "DELETE" }));
    expect(fetchMock.mock.calls[1][0]).toEqual(expect.stringContaining("/api/tiktok/tracked/tiktok%2Ftracked"));
    expect(fetchMock.mock.calls[1][1]).toEqual(expect.objectContaining({ method: "DELETE" }));
  });
});
