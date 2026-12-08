import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { getTikTokTrackedPosts, refreshTikTokTrackedPost } from "@/lib/postbridge";
import { InsightsTab } from "./InsightsTab";

vi.mock("@/lib/postbridge", () => ({
  getAccountInsights: vi.fn().mockResolvedValue({ highlights: [], performance_posts: [] }),
  getTikTokTrackedPosts: vi.fn(),
  refreshTikTokTrackedPost: vi.fn(),
}));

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
