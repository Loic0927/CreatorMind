import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TikTokPostTab } from "./TikTokPostTab";
import { getTikTokTrackedPost, refreshTikTokTrackedPost, type TikTokTrackedPost } from "@/lib/postbridge";

vi.mock("@/lib/postbridge", () => ({
  getTikTokTrackedPost: vi.fn(),
  refreshTikTokTrackedPost: vi.fn(),
}));

const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };
const comparablePost = {
  id: "tracked",
  video_id: "video",
  caption: "A tracked TikTok",
  created_at: "2026-11-20T00:00:00Z",
  analysis: {
    comparable: true,
    comparable_count: 2,
    summary: "The existing Summary stays visible.",
    summary_status: "ready",
    comparison_feedback_status: "none",
    comparison_feedback: null,
    stands_out: [],
    weaker: [],
    usual_ranges: [
      {
        metric: "views",
        value: 300,
        usual_min: 100,
        usual_max: 200,
        status: "above",
        rank: 1,
        group_size: 3,
        band_start: 0,
        band_end: 50,
        marker: 100,
      },
    ],
    age_days: 4,
    media_format: "Video",
    audience_comments: { state: "unavailable", message: "TikTok comment text is unavailable." },
  },
} satisfies TikTokTrackedPost;
const comparison = {
  verdict: "mixed",
  overview: "Views and likes moved differently.",
  strengths: [{ fact_id: "comparison_rows", statement: "Views were above the usual range." }],
  weaknesses: [{ fact_id: "comparison_rows", statement: "Likes were below the usual range." }],
  audience_reaction: "TikTok Display API provides the public comment count, but not comment text.",
  improvements: [{ fact_id: "comparison_rows", statement: "Try the structure of a higher-like post." }],
  next_test: "Compare likes on the next video.",
} satisfies NonNullable<NonNullable<TikTokTrackedPost["analysis"]>["comparison_feedback"]>;

function withComparison(status: "ready" | "pending" | "none"): TikTokTrackedPost {
  return {
    ...comparablePost,
    analysis: {
      ...comparablePost.analysis,
      comparison_feedback_status: status,
      comparison_feedback: status === "ready" ? comparison : null,
    },
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("TikTokPostTab", () => {
  it("hides the report until the 24-hour mark and then refreshes stale metrics", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T23:59:00Z"));
    const availableAt = "2026-11-21T00:00:00Z";
    const waiting = {
      ...comparablePost,
      views: 300,
      analysis: {
        ...comparablePost.analysis,
        summary: null,
        summary_sections: null,
        summary_status: "waiting_24h",
        summary_available_at: availableAt,
      },
    } satisfies TikTokTrackedPost;
    vi.mocked(getTikTokTrackedPost)
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce({
        ...waiting,
        analysis: { ...waiting.analysis, summary_status: "pending" },
      });
    vi.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce({ ...comparablePost, views: 300 });

    await act(async () => {
      render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);
    });
    expect(screen.getByText(/Your analysis will be available 24 hours/)).toBeInTheDocument();
    expect(screen.getByText(comparablePost.caption)).toBeInTheDocument();
    expect(screen.queryByText("300")).not.toBeInTheDocument();
    expect(screen.queryByText(comparablePost.analysis.summary)).not.toBeInTheDocument();
    expect(screen.queryByText("Usual range")).not.toBeInTheDocument();
    expect(screen.queryByText("Audience comments")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh metrics" })).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(screen.getByText(/Your analysis will be available 24 hours/)).toBeInTheDocument();
    expect(getTikTokTrackedPost).toHaveBeenCalledTimes(1);
    expect(refreshTikTokTrackedPost).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getTikTokTrackedPost).toHaveBeenCalledTimes(2);
    expect(refreshTikTokTrackedPost).toHaveBeenCalledTimes(1);
    expect(screen.getByText("300")).toBeInTheDocument();
    expect(screen.getByText(comparablePost.analysis.summary)).toBeInTheDocument();
    expect(screen.getByText("Usual range")).toBeInTheDocument();
    expect(screen.getByText("Audience comments")).toBeInTheDocument();
  });

  it.each(["ready", "none"] as const)(
    "renders the %s comparison state without refreshing or polling",
    async (status) => {
      vi.useFakeTimers();
      vi.mocked(getTikTokTrackedPost).mockResolvedValueOnce(withComparison(status));

      await act(async () => {
        render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);
      });

      expect(screen.getByText(comparablePost.analysis.summary)).toBeInTheDocument();
      expect(screen.getByText("Usual range")).toBeInTheDocument();
      if (status === "ready") {
        for (const text of [
          "How this post compares",
          "Mixed",
          comparison.overview,
          "Strengths",
          "Needs work",
          "Audience reaction",
          comparison.audience_reaction,
          "What to improve",
          "Next test",
        ]) {
          expect(screen.getByText(text)).toBeInTheDocument();
        }
      } else {
        expect(screen.queryByText("How this post compares")).not.toBeInTheDocument();
      }
      await act(() => vi.advanceTimersByTimeAsync(300_000));
      expect(getTikTokTrackedPost).toHaveBeenCalledTimes(1);
      expect(refreshTikTokTrackedPost).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it.each(["ready", "none"] as const)("refreshes pending feedback once and stops polling at %s", async (status) => {
    vi.useFakeTimers();
    const pending = withComparison("pending");
    vi.mocked(getTikTokTrackedPost)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(withComparison(status));
    vi.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce({
      ...pending,
      analysis: {
        ...comparablePost.analysis,
        summary_status: "pending",
        summary: "Updating the summary.",
      },
    });

    await act(async () => {
      render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);
    });
    expect(refreshTikTokTrackedPost).toHaveBeenCalledWith(session, "tracked");
    expect(screen.getByText(comparablePost.analysis.summary)).toBeInTheDocument();
    expect(screen.getByText("Usual range")).toBeInTheDocument();
    expect(screen.getByText("Your comparison is being prepared.")).toBeInTheDocument();
    expect(screen.queryByText("Updating the summary.")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.queryByText("Your comparison is being prepared.")).not.toBeInTheDocument();
    expect(screen.queryByText("How this post compares") !== null).toBe(status === "ready");
    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(getTikTokTrackedPost).toHaveBeenCalledTimes(3);
    expect(refreshTikTokTrackedPost).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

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
        summary_status: "ready",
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
    expect(screen.queryByText("Analyzing video content…")).not.toBeInTheDocument();
    expect(screen.queryByText("Content")).not.toBeInTheDocument();
    expect(screen.getByText(/not comment text/i)).toBeInTheDocument();
  });

  it("times out a stalled refresh poll and retries the refresh", async () => {
    vi.useFakeTimers();
    const analysis: NonNullable<TikTokTrackedPost["analysis"]> = {
      comparable: false,
      comparable_count: 0,
      summary: "Old summary.",
      summary_status: "ready",
      stands_out: [],
      weaker: [],
      usual_ranges: [],
      age_days: 4,
      media_format: "Video",
      audience_comments: { state: "unavailable", message: "Not available." },
    };
    const post: TikTokTrackedPost = {
      id: "tracked",
      video_id: "video",
      caption: "A TikTok post",
      created_at: "2026-11-20T00:00:00Z",
      analysis,
    };
    vi.mocked(getTikTokTrackedPost)
      .mockResolvedValueOnce(post)
      .mockImplementationOnce(() => new Promise(() => {}));
    vi.mocked(refreshTikTokTrackedPost)
      .mockResolvedValueOnce({ ...post, analysis: { ...analysis, summary_status: "pending", summary: "Fallback." } })
      .mockResolvedValueOnce({ ...post, analysis: { ...analysis, summary: "Fresh summary." } });

    await act(async () => {
      render(<TikTokPostTab session={session} trackedId="tracked" onBack={() => {}} />);
    });
    expect(screen.getByText("Old summary.")).toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Refresh metrics" });
    expect(refresh.parentElement).toHaveClass("mt-auto", "items-end", "justify-between");
    expect(refresh.previousElementSibling).toHaveTextContent("Video · 4 days");
    fireEvent.click(refresh);
    expect(screen.queryByText("Old summary.")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(299_999));
    expect(screen.getByRole("status", { name: "Analyzing your post" })).toBeInTheDocument();
    expect(screen.queryByText("Fallback.")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Analysis timed out after 5 minutes.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(screen.getByText("Fresh summary.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(refreshTikTokTrackedPost).toHaveBeenCalledTimes(2);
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
