import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { getConnection, getTikTokConnection, getTikTokTrackedPosts, getTrackedPosts } from "../services/api";
import { TrackedPost } from "../types";
import { HomeScreen } from "./HomeScreen";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock("../services/api", () => ({
  connectInstagram: jest.fn(),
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

    fireEvent.press(view.getByRole("tab", { name: "TikTok" }));

    expect(await view.findByText("TikTok item")).toBeTruthy();
    expect(view.queryByLabelText("Instagram item")).toBeNull();
  });
});
