import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Alert, Linking } from "react-native";
import {
  deleteTikTokTrackedPost,
  getConnection,
  getInstagramMedia,
  getTikTokConnection,
  getTikTokMedia,
  getTikTokTrackedPosts,
  getTrackedPosts,
} from "../services/api";
import { TrackedPost } from "../types";
import { HomeScreen } from "./HomeScreen";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock("../services/api", () => ({
  connectInstagram: jest.fn(),
  deleteTikTokTrackedPost: jest.fn(),
  deleteTrackedPost: jest.fn(),
  getConnection: jest.fn(),
  getInstagramMedia: jest.fn(),
  getTikTokConnection: jest.fn(),
  getTikTokMedia: jest.fn(),
  getTikTokTrackedPosts: jest.fn(),
  getTrackedPosts: jest.fn(),
  trackPost: jest.fn(),
  trackTikTokPost: jest.fn(),
}));

const instagramPost: TrackedPost = {
  tracking: { id: "instagram-tracked" },
  media: {
    id: "instagram-media",
    instagram_media_id: "instagram-media",
    media_type: "IMAGE",
    caption: "Instagram item",
    published_at: "2026-11-01T00:00:00Z",
  },
};

describe("HomeScreen platform switching", () => {
  it("opens Instagram and TikTok permalinks instead of Analyze", async () => {
    const instagramUrl = "https://www.instagram.com/reel/coin/";
    const tiktokUrl = "https://www.tiktok.com/@creator/video/123";
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true });
    jest.mocked(getTrackedPosts).mockResolvedValue({
      items: [{ ...instagramPost, media: { ...instagramPost.media, permalink: instagramUrl } }],
    });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({
      items: [{ id: "clip", video_id: "clip", caption: "TikTok clip", created_at: "2026-11-02", permalink: tiktokUrl }],
    });
    const onOpen = jest.fn();
    const onOpenTikTok = jest.fn();
    try {
      const view = await render(<HomeScreen accessToken="token" onOpen={onOpen} onOpenTikTok={onOpenTikTok} />);
      await fireEvent.press(await view.findByRole("button", { name: "Instagram item" }));
      await fireEvent.press(view.getByRole("tab", { name: "TikTok" }));
      await fireEvent.press(view.getByRole("button", { name: "TikTok clip" }));
      expect(openURL.mock.calls).toEqual([[instagramUrl], [tiktokUrl]]);
      expect(onOpen).not.toHaveBeenCalled();
      expect(onOpenTikTok).not.toHaveBeenCalled();
    } finally {
      openURL.mockRestore();
    }
  });

  it("shows only the selected platform's tracked posts", async () => {
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTrackedPosts).mockResolvedValue({ items: [instagramPost] });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({
      items: [
        {
          id: "tiktok-tracked",
          video_id: "video",
          caption: "TikTok item",
          published_at: "2026-11-02T00:00:00Z",
          created_at: "2026-11-02T00:00:00Z",
          views: 120,
          likes: 12,
        },
      ],
    });

    const view = await render(<HomeScreen accessToken="token" onOpen={jest.fn()} onOpenTikTok={jest.fn()} />);

    await waitFor(() => expect(view.getByLabelText("Instagram item")).toBeTruthy());
    expect(view.queryByText("TikTok item")).toBeNull();

    await fireEvent.press(view.getByRole("tab", { name: "TikTok" }));

    expect(await view.findByLabelText("TikTok item")).toBeTruthy();
    expect(view.getByLabelText("Remove tracked TikTok post")).toBeTruthy();
    expect(view.queryByText("Views")).toBeNull();
    expect(view.queryByLabelText("Instagram item")).toBeNull();
  });

  it("keeps a tracked Instagram Reel visible and tappable after its thumbnail fails", async () => {
    const reel: TrackedPost = {
      ...instagramPost,
      media: {
        ...instagramPost.media,
        media_type: "VIDEO",
        caption: "Coin Reel",
        thumbnail_url: "https://example.com/coin.jpg",
      },
    };
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTrackedPosts).mockResolvedValue({ items: [reel] });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: false, configured: true, status: "not_connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({ items: [] });
    const onOpen = jest.fn();
    const view = await render(<HomeScreen accessToken="token" onOpen={onOpen} onOpenTikTok={jest.fn()} />);

    await fireEvent(await view.findByTestId("tracked-post-thumbnail"), "error");
    expect(view.getByText("Coin Reel")).toBeTruthy();
    expect(view.queryByTestId("tracked-post-thumbnail")).toBeNull();
    expect(view.queryByText("No tracked Instagram posts yet.")).toBeNull();
    await fireEvent.press(view.getByRole("button", { name: "Coin Reel" }));
    expect(onOpen).toHaveBeenCalledWith(reel);
  });

  it("renders TikTok posts in rows of three with a visible fallback for missing thumbnails", async () => {
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTrackedPosts).mockResolvedValue({ items: [] });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({
      items: Array.from({ length: 4 }, (_, index) => ({
        id: `tracked-${index}`,
        video_id: `video-${index}`,
        caption: `TikTok clip ${index + 1}`,
        created_at: "2026-11-02T00:00:00Z",
      })),
    });
    const view = await render(<HomeScreen accessToken="token" onOpen={jest.fn()} onOpenTikTok={jest.fn()} />);
    await view.findByText("No tracked Instagram posts yet.");
    await fireEvent.press(view.getByRole("tab", { name: "TikTok" }));

    const rows = view.getAllByTestId("tracked-post-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContainElement(view.getByText("TikTok clip 3"));
    expect(rows[1]).toContainElement(view.getByText("TikTok clip 4"));
  });

  it("switches platform inside Add a post and keeps media cards compact", async () => {
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTrackedPosts).mockResolvedValue({ items: [] });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({ items: [] });
    jest.mocked(getInstagramMedia).mockResolvedValue({
      status: "connected",
      items: [
        {
          id: "instagram-available",
          caption: "Instagram available",
          published_at: "2026-11-01T00:00:00Z",
        },
      ],
    });
    jest.mocked(getTikTokMedia).mockResolvedValue({
      items: [{ id: "tiktok-available", caption: "TikTok available" }],
    });

    const view = await render(<HomeScreen accessToken="token" onOpen={jest.fn()} onOpenTikTok={jest.fn()} />);

    await view.findByText("Add a post");
    await fireEvent.press(view.getByText("Add a post"));
    expect(await view.findByLabelText("Track Instagram available")).toBeTruthy();

    const tikTokTabs = view.getAllByRole("tab", { name: "TikTok" });
    await fireEvent.press(tikTokTabs[tikTokTabs.length - 1]);

    const tikTokChoice = await view.findByLabelText("Track TikTok available");
    expect(getTikTokMedia).toHaveBeenCalledWith("token");
    expect(tikTokChoice).toHaveStyle({ width: 132, alignSelf: "flex-start" });
  });

  it("removes a tracked TikTok from the same grid control used by Instagram", async () => {
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTrackedPosts).mockResolvedValue({ items: [] });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(getTikTokTrackedPosts).mockResolvedValue({
      items: [
        {
          id: "tiktok-tracked",
          video_id: "video",
          caption: "TikTok removable",
          created_at: "2026-11-02T00:00:00Z",
        },
      ],
    });
    jest.mocked(deleteTikTokTrackedPost).mockResolvedValue({ stopped: true });
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
      void buttons?.[1]?.onPress?.();
    });
    const view = await render(<HomeScreen accessToken="token" onOpen={jest.fn()} onOpenTikTok={jest.fn()} />);

    await view.findByText("No tracked Instagram posts yet.");
    await fireEvent.press(view.getByRole("tab", { name: "TikTok" }));
    await fireEvent.press(view.getByLabelText("Remove tracked TikTok post"));

    await waitFor(() => expect(deleteTikTokTrackedPost).toHaveBeenCalledWith("token", "tiktok-tracked"));
    expect(view.queryByLabelText("TikTok removable")).toBeNull();
    alert.mockRestore();
  });
});
