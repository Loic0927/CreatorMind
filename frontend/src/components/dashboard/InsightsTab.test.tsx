import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, onTestFinished, vi } from "vitest";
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
    expect(screen.getByRole("heading", { name })).toHaveClass("text-center", "md:text-left");
  }
  expect(screen.queryByText("Legacy copy")).not.toBeInTheDocument();
  expect(screen.queryByText("Outstanding post")).not.toBeInTheDocument();
  expect(screen.queryByText("Overall performance among mature posts of the same format.")).not.toBeInTheDocument();
  expect(screen.getByText("0.25%").tagName).toBe("STRONG");
  expect(screen.queryByText("Extra observation.")).not.toBeInTheDocument();
  const outstanding = screen.getByRole("button", { name: "Open outstanding post, Sep 1, 2026" });
  const weaker = screen.getByRole("button", { name: "Open weaker post 1, Dec 1, 2025" });
  for (const thumbnail of [outstanding, weaker]) {
    expect(thumbnail).toHaveClass("shrink-0");
    expect(thumbnail.parentElement).toHaveClass("justify-center", "md:justify-start");
  }
  await userEvent.click(outstanding);
  expect(onOpen).toHaveBeenLastCalledWith("best");
  await userEvent.click(weaker);
  expect(onOpen).toHaveBeenLastCalledWith("weak");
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
  expect(table.queryByRole("columnheader", { name: /Rank/ })).not.toBeInTheDocument();
  expect(rows()[0]).toHaveTextContent("Dec 2");
  expect(table.getByRole("columnheader", { name: "Date" })).toHaveAttribute("aria-sort", "descending");

  await user.click(table.getByRole("button", { name: "Reach" }));
  expect(table.getByRole("columnheader", { name: "Reach" })).toHaveAttribute("aria-sort", "descending");
  expect(rows()[0]).not.toHaveTextContent("Dec 2");
  await user.click(table.getByRole("button", { name: "Reach" }));
  expect(rows()[0]).not.toHaveTextContent("Dec 2"); // no toggle: always highest first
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
  for (const column of ["Post", "Views", "Likes", "Eng.", "Shares", "Comments", "Date"]) {
    expect(screen.getByRole("columnheader", { name: new RegExp(column) })).toBeInTheDocument();
  }
  expect(screen.queryByText("Track a TikTok post first.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
});

it.each([
  ["Instagram", "Reach"],
  ["TikTok", "Likes"],
])("uses the selected value and an anchored sort dropdown on mobile for %s", async (platform, option) => {
  const matchMedia = window.matchMedia;
  const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    ...matchMedia(query),
    matches: query === "(max-width: 639px)",
  }));
  onTestFinished(() => {
    media.mockRestore();
  });
  if (platform === "TikTok") {
    vi.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({ items: [] });
  }
  const user = userEvent.setup();
  render(<InsightsTab session={session} onOpen={vi.fn()} />);
  if (platform === "TikTok") {
    await user.click(screen.getByRole("button", { name: platform }));
  }

  const trigger = await screen.findByRole("button", { name: "Sort posts: Newest" });
  expect(trigger.textContent).toBe("Newest");
  await user.click(trigger);
  const listbox = screen.getByRole("listbox", { name: "Sort" });
  expect(listbox.closest(".unified-select-popover")).toHaveAttribute("data-placement", "bottom");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(within(listbox).getByRole("option", { name: option }));
  expect(trigger).toHaveAccessibleName(`Sort posts: ${option}`);
  expect(trigger.textContent).toBe(option);
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("columnheader", { name: option })).toHaveAttribute("aria-sort", "descending");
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

  expect(await screen.findByRole("table", { name: "Posts" })).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: /Rank/ })).not.toBeInTheDocument();
  const summary = within(screen.getByRole("region", { name: "Performance summary" }));
  await user.click(summary.getByRole("button", { name: /Highest views/ }));
  expect(onOpen).toHaveBeenCalledWith("tiktok:recent");
  expect(screen.getByRole("heading", { name: "Next post recipe" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Open outstanding post, Dec 7" }));
  expect(onOpen).toHaveBeenLastCalledWith("tiktok:recent");
  const rows = within(screen.getByRole("table", { name: "Posts" })).getAllByRole("row");
  expect(rows[1]).not.toHaveTextContent("Top views");

  await user.click(screen.getAllByRole("button", { name: "Refresh" })[0]);

  await vi.waitFor(() => expect(refreshTikTokTrackedPost).toHaveBeenCalledWith(session, recent.id));
});
