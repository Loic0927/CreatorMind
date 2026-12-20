import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { getAccountInsights, getTikTokTrackedPosts, refreshTikTokTrackedPost } from "@/lib/postbridge";
import { InsightsTab } from "./InsightsTab";

vi.mock("@/lib/postbridge", () => ({
  getAccountInsights: vi.fn().mockResolvedValue({ highlights: [], performance_posts: [] }),
  getTikTokTrackedPosts: vi.fn(),
  refreshTikTokTrackedPost: vi.fn(),
}));

const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };
const instagram = {
  highlights: [],
  performance_posts: [
    {
      tracked_post_id: "best",
      instagram_media_id: "media",
      published_at: "2026-12-01",
      media_type: "IMAGE",
      media_type_label: "Image",
      mature: true,
      has_metrics: true,
      needs_refresh: false,
      metrics: {
        reach: 1200,
        views: null,
        likes: null,
        comments: null,
        saves: null,
        shares: null,
        engagement_rate: null,
      },
      rank: null,
      comparison_size: 0,
    },
  ],
  needs_refresh_after_hours: 24,
  sync_status: "ok" as const,
};

it("renders a structured Instagram Insight instead of legacy copy", async () => {
  const best = { tracked_post_id: "best", thumbnail_url: "/best.jpg", published_at: "2026-12-01" };
  vi.mocked(getAccountInsights).mockResolvedValueOnce({
    ...instagram,
    next_post_suggestion: "Legacy copy",
    insight_status: "ready",
    insight: {
      best_post: { ...best, headline_metric: { label: "Reach", value: 1200 } },
      weakest_posts: [{ ...best, tracked_post_id: "weak" }],
      strengths: ["Clear opening."],
      weaknesses: ["Weaker posts introduce the topic later."],
      next_post_plan: ["Keep the format and test a new CTA."],
    },
  });
  const onOpen = vi.fn();
  render(<InsightsTab session={session} onOpen={onOpen} />);
  expect(await screen.findByRole("heading", { name: "Insight" })).toBeInTheDocument();
  for (const name of ["Outstanding post", "Need improvement", "Next post recipe"]) {
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  }
  expect(screen.queryByText("Legacy copy")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open weaker post 1" }));
  expect(onOpen).toHaveBeenCalledWith("weak");
});

it("uses the legacy text when a structured Insight is unavailable", async () => {
  vi.mocked(getAccountInsights).mockResolvedValueOnce({
    ...instagram,
    insight: null,
    next_post_suggestion: "Old insight.",
  });
  render(<InsightsTab session={session} onOpen={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: "Insight" })).toBeInTheDocument();
  expect(screen.getByText("Old insight.")).toBeInTheDocument();
});

it("keeps the posts list and sort control visible when TikTok has no tracked posts", async () => {
  vi.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({ items: [], insight_status: "none" });
  const user = userEvent.setup();
  render(<InsightsTab session={session} onOpen={vi.fn()} />);

  expect(await screen.findByRole("heading", { name: "Posts" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sort" })).toHaveTextContent("Sort: Newest");

  await user.click(screen.getByRole("button", { name: "TikTok" }));
  expect(await screen.findByRole("heading", { name: "Posts" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sort" })).toHaveTextContent("Sort: Newest");
  for (const column of ["Rank", "Post", "Views", "Likes", "Eng.", "Shares", "Comments", "Date"]) {
    expect(screen.getByText(column, { exact: true })).toBeInTheDocument();
  }
  expect(screen.queryByText("Track a TikTok post first.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
});

it("shows TikTok views ranks independently of row order and reloads them after refresh", async () => {
  const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };
  const recent = {
    id: "recent",
    video_id: "recent",
    caption: "Recent post",
    created_at: "2026-12-07T00:00:00Z",
    views: 100,
    likes: 10,
    engagement_rate: 10,
    shares: 0,
    comments: 0,
    rank: null,
  };
  const older = { ...recent, id: "older", video_id: "older", created_at: "2026-12-06T00:00:00Z", rank: 2 };
  vi.mocked(getTikTokTrackedPosts)
    .mockResolvedValueOnce({ items: [recent, older] })
    .mockResolvedValueOnce({
      items: [
        { ...recent, rank: 1 },
        { ...older, rank: 3 },
      ],
    });
  vi.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce(recent);

  const user = userEvent.setup();
  render(<InsightsTab session={session} onOpen={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "TikTok" }));

  expect(await screen.findAllByText("#2")).toHaveLength(2);
  expect(screen.getAllByText("–")).toHaveLength(2);
  expect(screen.queryAllByText("#1")).toHaveLength(0);

  await user.click(screen.getAllByRole("button", { name: "Refresh" })[0]);

  expect(await screen.findAllByText("#3")).toHaveLength(2);
  expect(screen.getAllByText("#1")).toHaveLength(2);
  expect(screen.queryAllByText("–")).toHaveLength(0);
  expect(refreshTikTokTrackedPost).toHaveBeenCalledWith(session, recent.id);
});
