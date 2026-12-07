import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TikTokPostTab } from "./TikTokPostTab";
import { getTikTokTrackedPost } from "@/lib/postbridge";

vi.mock("@/lib/postbridge", () => ({
  getTikTokTrackedPost: vi.fn(),
  refreshTikTokTrackedPost: vi.fn(),
}));

const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TikTokPostTab", () => {
  it("shows official metrics and the TikTok analysis report", async () => {
    vi.mocked(getTikTokTrackedPost).mockResolvedValueOnce({
      id: "tracked",
      video_id: "video",
      caption: "A TikTok post",
      published_at: "2026-11-20T00:00:00Z",
      created_at: "2026-11-20T00:00:00Z",
      views: 1234,
      likes: 120,
      comments: 4,
      shares: 3,
      engagement_rate: 10.3,
      analysis: {
        comparable: false,
        comparable_count: 0,
        summary: "This TikTok is ready for review.",
        summary_status: "pending",
        summary_sections: {
          verdict: "Sharing was the clearest signal.",
          post_type: "share_driven",
          insights: [
            {
              fact_id: "post_type",
              observation: "Shares led interactions.",
              meaning: "The format may be easy to pass along.",
            },
            {
              fact_id: "retention",
              observation: "The average watch span was short.",
              meaning: "An earlier payoff is worth testing.",
            },
            {
              fact_id: "media_analysis",
              observation: "The reveal comes late.",
              meaning: "Some viewers may miss the result.",
            },
          ],
          worked: [{ fact_id: "post_type", statement: "Keep the recognizable format." }],
          improve: [{ fact_id: "retention", statement: "Preview the result earlier." }],
          next_test: "Test an earlier payoff and compare average watch time.",
          hashtags_note: "No preferred hashtags are set.",
          comments_note: "Comment text is unavailable.",
        },
        stands_out: [],
        weaker: [],
        usual_ranges: [],
        age_days: 4,
        media_format: "Video",
        audience_comments: {
          state: "unavailable",
          message: "TikTok provides the public comment count, but not comment text.",
        },
      },
    });

    render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);

    expect(await screen.findByText("1,234")).toBeInTheDocument();
    expect(screen.getByText("10.3%")).toBeInTheDocument();
    expect(screen.getByText("Sharing was the clearest signal.")).toBeInTheDocument();
    expect(screen.getByText("The format may be easy to pass along.")).toBeInTheDocument();
    expect(screen.getByText("Key insights")).toBeInTheDocument();
    expect(screen.queryByText("Content")).not.toBeInTheDocument();
    expect(screen.getByText(/not comment text/i)).toBeInTheDocument();
  });

  it("does not show an external Open on TikTok link", async () => {
    vi.mocked(getTikTokTrackedPost).mockResolvedValueOnce({
      id: "tracked",
      video_id: "video",
      caption: "A TikTok post",
      published_at: "2026-11-20T00:00:00Z",
      created_at: "2026-11-20T00:00:00Z",
      permalink: "https://www.tiktok.com/@creator/video/1",
      views: 1234,
      likes: 120,
      comments: 4,
      shares: 3,
      engagement_rate: 10.3,
      analysis: {
        comparable: false,
        comparable_count: 0,
        summary: "This TikTok is ready for review.",
        stands_out: [],
        weaker: [],
        usual_ranges: [],
        age_days: 4,
        media_format: "Video",
        audience_comments: { state: "unavailable", message: "Not available." },
      },
    });

    render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);

    expect(await screen.findByText("1,234")).toBeInTheDocument();
    expect(screen.queryByText("Open on TikTok")).not.toBeInTheDocument();
  });
});
