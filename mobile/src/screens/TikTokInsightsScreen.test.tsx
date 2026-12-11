import { fireEvent, render } from "@testing-library/react-native";
import { getTikTokTrackedPosts, refreshTikTokTrackedPost } from "../services/api";
import { TikTokInsightsScreen } from "./TikTokInsightsScreen";

jest.mock("../services/api", () => ({
  getTikTokTrackedPosts: jest.fn(),
  refreshTikTokTrackedPost: jest.fn(),
}));

it("renders the structured Insight and opens the best post", async () => {
  const post = { id: "best", video_id: "best", caption: "Caption", created_at: "2026-12-01", views: 1200 };
  const thumbnail = {
    tracked_post_id: "best",
    thumbnail_url: "https://example.test/best.jpg",
    published_at: "2026-12-01",
  };
  jest.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({
    items: [post],
    insight_status: "ready",
    next_post_suggestion: "Old suggestion",
    insight: {
      best_post: { ...thumbnail, headline_metric: { label: "Views", value: 1200 } },
      weakest_posts: [{ ...thumbnail, tracked_post_id: "weak" }],
      strengths: ["Clear opening."],
      weaknesses: ["The weaker post had a slower opening."],
      next_post_plan: ["Try a more direct caption."],
    },
  });
  const onOpen = jest.fn();
  const view = await render(<TikTokInsightsScreen accessToken="token" onOpen={onOpen} onPlatformChange={jest.fn()} />);
  expect(await view.findByText("Insight")).toBeTruthy();
  for (const heading of ["Outstanding post", "Need improvement", "Next post recipe"]) {
    expect(view.getByText(heading)).toBeTruthy();
  }
  expect(view.queryByText("Old suggestion")).toBeNull();
  await fireEvent.press(view.getByLabelText("Open best post"));
  expect(onOpen).toHaveBeenCalledWith(post);
});

it("shows TikTok views ranks independently of row order and reloads them after refresh", async () => {
  const recent = {
    id: "recent",
    video_id: "recent",
    caption: "Recent post",
    created_at: "2026-12-07T00:00:00Z",
    views: 100,
    rank: null,
  };
  const older = { ...recent, id: "older", video_id: "older", created_at: "2026-12-06T00:00:00Z", rank: 2 };
  jest
    .mocked(getTikTokTrackedPosts)
    .mockResolvedValueOnce({ items: [recent, older] })
    .mockResolvedValueOnce({
      items: [
        { ...recent, rank: 1 },
        { ...older, rank: 3 },
      ],
    });
  jest.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce(recent);

  const view = await render(
    <TikTokInsightsScreen accessToken="token" onOpen={jest.fn()} onPlatformChange={jest.fn()} />,
  );
  expect(await view.findByText("#2")).toBeTruthy();
  expect(view.getByText("–")).toBeTruthy();
  expect(view.queryByText("#1")).toBeNull();

  await fireEvent.press(view.getAllByText("Refresh")[0], { stopPropagation: jest.fn() });

  expect(await view.findByText("#3")).toBeTruthy();
  expect(view.getByText("#1")).toBeTruthy();
  expect(view.queryByText("–")).toBeNull();
  expect(refreshTikTokTrackedPost).toHaveBeenCalledWith("token", recent.id);
});
