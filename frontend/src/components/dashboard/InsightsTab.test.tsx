import { render, screen, within } from "@testing-library/react";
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

it("shows Instagram insight sections, dated thumbnails and bold facts", async () => {
  const best = { tracked_post_id: "best", thumbnail_url: "/best.jpg", published_at: "2026-09-01" };
  const weak = { ...best, tracked_post_id: "weak", published_at: "2025-12-01" };
  vi.mocked(getAccountInsights).mockResolvedValueOnce({
    ...instagram,
    performance_posts: [
      { ...instagram.performance_posts[0], published_at: best.published_at },
      { ...instagram.performance_posts[0], ...weak },
    ],
    next_post_suggestion: "Legacy copy",
    insight_status: "ready",
    insight: {
      best_post: { ...best, headline_metric: { label: "Reach", value: 1200 } },
      selection_basis: "Overall performance among mature posts of the same format.",
      weakest_posts: [weak],
      strengths: ["Comments per reach: 0.25% (No. 1 among comparable posts).", "Clear opening.", "Extra observation."],
      weaknesses: ["Weaker posts introduce the topic later."],
      next_post_plan: ["Keep the format and test a new CTA."],
    },
  });
  const onOpen = vi.fn();
  render(<InsightsTab session={session} onOpen={onOpen} />);
  expect(await screen.findByRole("heading", { name: "Insight" })).toBeInTheDocument();
  for (const name of ["What worked", "Needs improvement", "Next post recipe"]) {
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  }
  expect(screen.queryByText("Legacy copy")).not.toBeInTheDocument();
  expect(screen.getByText("Outstanding post")).toBeInTheDocument();
  expect(screen.getByText("Overall performance among mature posts of the same format.")).toBeInTheDocument();
  expect(screen.getByText("0.25%").tagName).toBe("STRONG");
  expect(screen.queryByText("Extra observation.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open outstanding post, Sep 1, 2026" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open weaker post 1, Dec 1, 2025" }));
  expect(onOpen).toHaveBeenCalledWith("weak");
});

it("shows the pending status with the table while a matching Insight is generated", async () => {
  vi.mocked(getAccountInsights).mockResolvedValueOnce({
    ...instagram,
    insight: null,
    insight_status: "pending",
    next_post_suggestion: "Old insight said 4 comments.",
  });
  render(<InsightsTab session={session} onOpen={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: "Insight" })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Your insight is being prepared.");
  expect(screen.queryByText(/4 comments/)).not.toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Posts" })).toBeInTheDocument();
});

it("links the shared summary to posts and sorts the Instagram table by header", async () => {
  const best = {
    ...instagram.performance_posts[0],
    rank: 1,
    metrics: { ...instagram.performance_posts[0].metrics, engagement_rate: 9 },
  };
  const weak = {
    ...best,
    tracked_post_id: "weak",
    published_at: "2026-12-02",
    rank: 2,
    metrics: { ...best.metrics, reach: 400, engagement_rate: 2 },
  };
  vi.mocked(getAccountInsights).mockResolvedValueOnce({
    ...instagram,
    performance_posts: [weak, best],
    highlights: [
      { ...best, label: "Highest reach", metric: "reach", value: 1200 },
      { ...weak, label: "Lowest reach", metric: "reach", value: 400 },
      { ...best, label: "Highest engagement", metric: "engagement_rate", value: 9 },
      { ...weak, label: "Lowest engagement", metric: "engagement_rate", value: 2 },
    ],
  });
  const onOpen = vi.fn();
  const user = userEvent.setup();
  render(<InsightsTab session={session} onOpen={onOpen} />);

  const summary = await screen.findByRole("region", { name: "Performance summary" });
  expect(within(summary).getAllByRole("button")).toHaveLength(4);
  await user.click(within(summary).getByRole("button", { name: /Highest reach/ }));
  expect(onOpen).toHaveBeenCalledWith("best");

  const table = within(screen.getByRole("table", { name: "Posts" }));
  const rows = () => table.getAllByRole("row").slice(1);
  const rankHeader = table.getByRole("button", { name: "Rank" });
  expect(rankHeader).toHaveAttribute("title", "Rank by views among mature posts of the same format");
  expect(rows()[0]).toHaveTextContent("#2");
  expect(rows()[1]).toHaveTextContent("Top reach");
  expect(rows()[1]).toHaveTextContent("Top engagement");
  expect(table.getByRole("columnheader", { name: "Date" })).toHaveAttribute("aria-sort", "descending");
  expect(within(rows()[0]).getByText("Dec 2").closest("td")).not.toHaveClass("font-black");

  await user.click(rankHeader);
  expect(table.getByRole("columnheader", { name: /Rank/ })).toHaveAttribute("aria-sort", "ascending");
  expect(rows()[0]).toHaveTextContent("#1");
  await user.click(rankHeader);
  expect(rows()[0]).toHaveTextContent("#2");
  await user.click(table.getByRole("button", { name: "Reach" }));
  expect(table.getByRole("columnheader", { name: "Reach" })).toHaveAttribute("aria-sort", "descending");
  expect(rows()[0]).toHaveTextContent("#1");
  expect(within(rows()[0]).getByText("#1").closest("td")).toHaveClass("text-muted");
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
    expect(screen.getByRole("columnheader", { name: new RegExp(column) })).toBeInTheDocument();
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
  const older = {
    ...recent,
    id: "older",
    video_id: "older",
    created_at: "2026-12-06T00:00:00Z",
    rank: 2,
    views: 80,
    engagement_rate: 12.5,
  };
  vi.mocked(getTikTokTrackedPosts)
    .mockResolvedValueOnce({
      items: [recent, older],
      insight_status: "ready",
      insight: {
        best_post: {
          tracked_post_id: recent.id,
          published_at: recent.created_at,
          thumbnail_url: "/recent.jpg",
          headline_metric: { label: "Views", value: 100 },
        },
        weakest_posts: [],
        strengths: ["Views: 100 (No. 1 among comparable posts)."],
        weaknesses: ["The captions have a broader focus."],
        next_post_plan: ["Keep the opening."],
      },
    })
    .mockResolvedValueOnce({
      items: [
        { ...recent, rank: 1 },
        { ...older, rank: 3 },
      ],
    });
  vi.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce(recent);

  const user = userEvent.setup();
  const onOpen = vi.fn();
  render(<InsightsTab session={session} onOpen={onOpen} />);
  await user.click(screen.getByRole("button", { name: "TikTok" }));

  expect(await screen.findByText("#2")).toBeInTheDocument();
  expect(screen.getByText("–")).toBeInTheDocument();
  expect(screen.queryByText("#1")).not.toBeInTheDocument();
  const summary = within(screen.getByRole("region", { name: "Performance summary" }));
  await user.click(summary.getByRole("button", { name: /Highest views/ }));
  expect(onOpen).toHaveBeenCalledWith("tiktok:recent");
  expect(screen.getByRole("heading", { name: "Next post recipe" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Open outstanding post, Dec 7" }));
  expect(onOpen).toHaveBeenLastCalledWith("tiktok:recent");
  const rows = within(screen.getByRole("table", { name: "Posts" })).getAllByRole("row");
  expect(rows[1]).toHaveTextContent("Top views");
  expect(rows[2]).toHaveTextContent("Top engagement");

  await user.click(screen.getAllByRole("button", { name: "Refresh" })[0]);

  expect(await screen.findByText("#3")).toBeInTheDocument();
  expect(screen.getByText("#1")).toBeInTheDocument();
  expect(screen.queryByText("–")).not.toBeInTheDocument();
  expect(refreshTikTokTrackedPost).toHaveBeenCalledWith(session, recent.id);
});
