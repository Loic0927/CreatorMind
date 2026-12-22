import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalyzeTab } from "./AnalyzeTab";
import {
  getTikTokTrackedPosts,
  getTrackedPost,
  getTrackedPosts,
  refreshTrackedPost,
  type TrackedPost,
} from "@/lib/postbridge";

vi.mock("@/lib/postbridge", () => ({
  ApiError: class ApiError extends Error {},
  getTikTokTrackedPosts: vi.fn(),
  getTrackedPost: vi.fn(),
  getTrackedPosts: vi.fn(),
  refreshTrackedPost: vi.fn(),
}));

const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };

function postWithUnavailableComparison(
  reason: "too_early" | "too_few_posts" | null,
  comparisonBasis: "same_age" | "lifetime",
  analysisOverrides: Partial<NonNullable<TrackedPost["analysis"]>> = {},
): TrackedPost {
  return {
    tracking: { id: "tracked-post" },
    media: {
      id: "media",
      caption: "A tracked post",
      published_at: "2026-11-01T00:00:00Z",
    },
    analysis: {
      comparable: false,
      comparable_count: 2,
      required_comparable_posts: 6,
      comparison_basis: comparisonBasis,
      not_comparable_reason: reason,
      summary_sections: null,
      summary_status: "none",
      summary_available_at: "2026-11-02T00:00:00Z",
      comparison_feedback: null,
      comparison_feedback_status: "none",
      stands_out: [],
      weaker: [],
      usual_ranges: [],
      audience_comments: { state: "feature_off" },
      age_days: 1,
      media_format: "Image",
      ...analysisOverrides,
    },
  };
}

const missingComparison = postWithUnavailableComparison(null, "lifetime", {
  comparable: true,
  comparable_count: 8,
  summary_status: "ready",
  comparison_feedback_status: "pending",
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.mocked(getTrackedPost).mockReset();
  vi.mocked(refreshTrackedPost).mockReset();
  vi.clearAllMocks();
});

describe("AnalyzeTab", () => {
  it.each(["Instagram", "TikTok"] as const)("shows the %s card caption without hashtags", async (platform) => {
    const caption = "Newest tracked post";
    const post = postWithUnavailableComparison(null, "lifetime");
    vi.mocked(getTrackedPosts).mockResolvedValueOnce({
      items: platform === "Instagram" ? [{ ...post, media: { ...post.media, caption: caption + " #cardtag" } }] : [],
    });
    vi.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({
      items:
        platform === "TikTok"
          ? [
              {
                id: "tracked-tiktok",
                video_id: "video",
                caption: caption + " #cardtag",
                published_at: "2026-11-24T00:00:00Z",
                created_at: "2026-11-24T00:00:00Z",
              },
            ]
          : [],
    });

    render(<AnalyzeTab session={session} onClear={() => {}} />);
    if (platform === "TikTok") fireEvent.click(screen.getByRole("button", { name: platform }));

    const captionLine = await screen.findByText(caption);
    expect(captionLine).toHaveClass("truncate");
    expect(captionLine.parentElement).toHaveClass("flex", "h-full", "flex-col");
    expect(captionLine.nextElementSibling).toHaveClass("mt-auto", "grid-cols-3");
    expect(screen.queryByText(/#cardtag/)).not.toBeInTheDocument();
  });

  it.each([
    [
      "too_early",
      "same_age",
      "Carousel",
      9,
      "This post is 1 days old, so it's compared with other Carousels at the same age. Comparison needs at least 6 of them with data from that age — 6 of 6 available so far. Check back as more data comes in.",
    ],
    [
      "too_few_posts",
      "lifetime",
      "Reel",
      5,
      "Comparison unlocks once you have at least 6 other analyzed Reels to compare against. You have 5 so far — track 1 more.",
    ],
    [null, "lifetime", "Image", 0, "Comparison needs at least 6 other analyzed posts in the same format."],
  ] as const)(
    "explains unavailable comparisons (%s)",
    async (reason, comparisonBasis, media_format, comparable_count, message) => {
      const post = postWithUnavailableComparison(reason, comparisonBasis, { media_format, comparable_count });
      vi.mocked(getTrackedPost).mockResolvedValueOnce(post);
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.queryByText("How this post compares")).not.toBeInTheDocument();
    },
  );

  it("hides the report until the 24-hour mark and refreshes if the capture has not arrived", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-01T23:59:59Z"));
    const availableAt = "2026-11-02T00:00:00Z";
    const localTime = new Date(availableAt).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const post = postWithUnavailableComparison(null, "same_age", {
      comparable: true,
      summary_status: "waiting_24h",
      summary_available_at: availableAt,
      media_format: "Reel",
      video_watch: {
        average_watch_seconds: 18,
        duration_seconds: 30,
        estimated_watch_pct: 60,
        includes_replays: false,
      },
      usual_ranges: [
        {
          metric: "views",
          value: 200,
          usual_min: 50,
          usual_max: 100,
          status: "above",
          rank: 1,
          group_size: 7,
          band_start: 0,
          band_end: 50,
          marker: 100,
        },
      ],
    });
    vi.mocked(getTrackedPost).mockResolvedValueOnce(post).mockResolvedValueOnce(post);
    vi.mocked(refreshTrackedPost).mockResolvedValueOnce({
      ...post,
      analysis: { ...post.analysis!, summary_status: "ready" },
    });
    await act(async () => {
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    });
    expect(
      screen.getByText(`Your analysis will be available 24 hours after this post was published (around ${localTime}).`),
    ).toBeInTheDocument();
    expect(screen.getByText("A tracked post")).toBeInTheDocument();
    for (const label of ["Reach", "Engagement", "Usual range", "How this post compares", "Audience comments"]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Refresh metrics" })).not.toBeInTheDocument();
    expect(screen.queryByText("Avg. watch / Completion (est.)")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(getTrackedPost).toHaveBeenCalledTimes(1);
    expect(refreshTrackedPost).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Reach")).toBeInTheDocument();
    expect(screen.getByText("Avg. watch / Completion (est.)")).toBeInTheDocument();
    expect(screen.getByText("18 s / 30 s · 60%")).toBeInTheDocument();
    expect(screen.getByText("Usual range")).toBeInTheDocument();
    expect(screen.getByText("How this post compares")).toBeInTheDocument();
    expect(screen.getByText("Audience comments")).toBeInTheDocument();
  });

  it.each([
    ["conversation", "Conversation"],
    ["share_driven", "Share-driven"],
  ] as const)("shows the summary and comparison verdicts without a %s badge", async (postType, badge) => {
    const post = postWithUnavailableComparison(null, "lifetime", {
      comparable: true,
      comparable_count: 6,
      summary_status: "ready",
      summary_sections: {
        verdict: "Sharing was the clearest signal.",
        post_type: postType,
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
      comparison_feedback_status: "ready",
      comparison_feedback: {
        verdict: "mixed",
        overview: "Views were above the usual range and saves were below it.",
        strengths: [{ fact_id: "comparison_rows", statement: "Views were above the usual range." }],
        weaknesses: [{ fact_id: "comparison_rows", statement: "Saves were below the usual range." }],
        audience_reaction: "Viewer reactions could not be read.",
        improvements: [{ fact_id: "comparison_rows", statement: "Add a recap of the main steps." }],
        next_test: "Compare saves after adding a recap.",
      },
    });
    vi.mocked(getTrackedPost).mockResolvedValueOnce(post);
    render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    expect(await screen.findByText("Mixed")).toBeInTheDocument();
    expect(refreshTrackedPost).not.toHaveBeenCalled();
    for (const label of [
      "Summary",
      "How this post compares",
      "Strengths",
      "Needs work",
      "Audience reaction",
      "What to improve",
      "Key insights",
      "Worked",
      "Improve",
      "Sharing was the clearest signal.",
      "Audience comments",
      "The format may be easy to pass along.",
      "Saves were below the usual range.",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByText(badge)).not.toBeInTheDocument();
    const feedbackGrid = screen.getByText("Worked").parentElement?.parentElement;
    expect(feedbackGrid).toHaveClass("grid-cols-1", "md:grid-cols-2");
    expect(feedbackGrid).toContainElement(screen.getByText("Improve"));
  });

  it("opens a ready summary without comparison feedback without refreshing", async () => {
    vi.mocked(getTrackedPost).mockResolvedValueOnce(
      postWithUnavailableComparison("too_few_posts", "lifetime", { summary_status: "ready" }),
    );
    render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);

    expect(await screen.findByText("A tracked post")).toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Refresh metrics" });
    expect(refresh.parentElement).toHaveClass("mt-auto", "items-end", "justify-between");
    expect(refresh.previousElementSibling).toHaveTextContent("Image · 1 days");
    expect(refreshTrackedPost).not.toHaveBeenCalled();
  });

  it("polls a pending summary without refreshing, even if comparison becomes pending later", async () => {
    vi.useFakeTimers();
    vi.mocked(getTrackedPost)
      .mockResolvedValueOnce(
        postWithUnavailableComparison("too_early", "same_age", {
          summary_status: "pending",
          comparison_feedback_status: "pending",
        }),
      )
      .mockResolvedValueOnce(missingComparison);

    await act(async () => {
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    });

    expect(screen.getByRole("status", { name: "Analyzing your post" })).toBeInTheDocument();
    expect(screen.queryByText("A tracked post")).not.toBeInTheDocument();
    expect(screen.queryByText("Summary")).not.toBeInTheDocument();
    expect(refreshTrackedPost).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(2);
    expect(refreshTrackedPost).not.toHaveBeenCalled();
  });

  it("refreshes the platform summary once and renders its three paragraphs", async () => {
    const content = {
      fact_id: "summary_signals",
      observation: "The first image shows a row of balcony plants.",
      meaning: "Saves were higher than on the same-format example.",
    };
    const summary = {
      verdict: "As a photo post, saves were its strongest signal.",
      insights: [content],
      worked: [{ fact_id: content.fact_id, statement: content.observation }],
      improve: [{ fact_id: content.fact_id, statement: "Put the three plants in the foreground." }],
      next_test: "Put the three plants in the foreground.",
      post_type: "save_driven" as const,
    };
    const pending = postWithUnavailableComparison(null, "lifetime", {
      summary_sections: summary,
      summary_status: "pending",
    });
    const ready = postWithUnavailableComparison(null, "lifetime", {
      summary_sections: summary,
      summary_status: "ready",
    });
    vi.mocked(getTrackedPost).mockResolvedValueOnce(pending);
    vi.mocked(refreshTrackedPost).mockResolvedValueOnce(ready);

    render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);

    const diagnosis = await screen.findByText(summary.verdict);
    expect(diagnosis.nextElementSibling).toHaveTextContent(`${content.observation} ${content.meaning}`);
    expect(diagnosis.nextElementSibling?.nextElementSibling).toHaveTextContent(summary.next_test);
    expect(screen.queryByText("Worked")).not.toBeInTheDocument();
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
  });

  it("refreshes an initially pending comparison once and starts polling after the POST returns", async () => {
    vi.useFakeTimers();
    const ready = postWithUnavailableComparison(null, "lifetime", {
      comparable: true,
      summary_status: "ready",
      comparison_feedback_status: "ready",
    });
    vi.mocked(getTrackedPost)
      .mockResolvedValueOnce(missingComparison)
      .mockResolvedValueOnce(missingComparison)
      .mockResolvedValueOnce(ready);
    let finishRefresh: (post: TrackedPost) => void = () => {};
    vi.mocked(refreshTrackedPost).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRefresh = resolve;
        }),
    );

    await act(async () => {
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    });

    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
    expect(refreshTrackedPost).toHaveBeenCalledWith(session, "tracked-post");
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(1);
    await act(async () => finishRefresh(missingComparison));
    await act(() => vi.advanceTimersByTimeAsync(4_999));
    expect(getTrackedPost).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getTrackedPost).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status", { name: "Analyzing your post" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(3);
    expect(screen.getByText("A tracked post")).toBeInTheDocument();
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["timeout", "Analysis timed out after 5 minutes."],
    ["POST failure", "Could not start comparison."],
  ])("offers Retry after a comparison %s and refreshes once more", async (failure, message) => {
    vi.useFakeTimers();
    vi.mocked(getTrackedPost).mockResolvedValue(missingComparison);
    const refresh = vi.mocked(refreshTrackedPost);
    if (failure === "timeout") refresh.mockResolvedValueOnce(missingComparison);
    else refresh.mockRejectedValueOnce(new Error(message));
    refresh.mockResolvedValueOnce(missingComparison);

    await act(async () => {
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    });
    if (failure === "timeout") await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
    const previousReads = vi.mocked(getTrackedPost).mock.calls.length;
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(getTrackedPost).toHaveBeenCalledTimes(previousReads + 1);
    expect(refreshTrackedPost).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(refreshTrackedPost).toHaveBeenCalledTimes(2);
  });

  it("hides the old report on Refresh and waits for both the summary and comparison", async () => {
    vi.useFakeTimers();
    const oldPost = postWithUnavailableComparison("too_early", "same_age");
    const quote =
      "A step by step guide to planning the whole shoot, with extra notes on locations, lighting and editing";
    const summary = {
      verdict: "Updated verdict.",
      post_type: "unknown" as const,
      insights: [],
      worked: [{ fact_id: "media_analysis", statement: `The cover “${quote}” sets up the video.` }],
      improve: [{ fact_id: "caption_signals", statement: 'Keep the caption "Start here".' }],
      next_test: "Updated next test.",
    };
    const pendingComparison = postWithUnavailableComparison(null, "same_age", {
      comparable: true,
      summary_status: "ready",
      summary_sections: summary,
      comparison_feedback_status: "pending",
    });
    vi.mocked(getTrackedPost)
      .mockResolvedValueOnce(oldPost)
      .mockResolvedValueOnce(pendingComparison)
      .mockResolvedValueOnce({
        ...pendingComparison,
        analysis: {
          ...pendingComparison.analysis!,
          comparison_feedback_status: "ready",
          comparison_feedback: {
            verdict: "mixed",
            overview: "Updated comparison.",
            strengths: [],
            weaknesses: [],
            audience_reaction: "Updated reaction.",
            improvements: [],
            next_test: "Updated comparison test.",
          },
        },
      });
    vi.mocked(refreshTrackedPost).mockResolvedValueOnce(
      postWithUnavailableComparison(null, "same_age", {
        summary_status: "pending",
        summary_sections: { ...summary, verdict: "Pending fallback." },
      }),
    );

    await act(async () => {
      render(<AnalyzeTab session={session} initialId="tracked-post" onClear={() => {}} />);
    });
    fireEvent.click(screen.getByRole("button", { name: "Refresh metrics" }));

    expect(screen.queryByText("A tracked post")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh metrics" })).not.toBeInTheDocument();
    expect(screen.getByRole("status").querySelectorAll("img")).toHaveLength(10);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.queryByText("Pending fallback.")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByText("Updated verdict.")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    expect(screen.getByText("Updated verdict.")).toBeInTheDocument();
    expect(screen.getByText("Updated comparison.")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText(/The cover “A step by step guide.*…” sets up the video\./)).toBeInTheDocument();
    expect(screen.getByText('Keep the caption "Start here".')).toBeInTheDocument();
    expect(summary.worked[0].statement).toContain(quote);
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
  });

  it("starts on the platform the dashboard remembers, so Back from a TikTok post stays on TikTok", async () => {
    vi.mocked(getTrackedPosts).mockResolvedValueOnce({ items: [] });
    vi.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({
      items: [
        {
          id: "tracked-tiktok",
          video_id: "video",
          caption: "Remembered TikTok post",
          published_at: "2026-11-24T00:00:00Z",
          created_at: "2026-11-24T00:00:00Z",
        },
      ],
    });

    render(<AnalyzeTab session={session} initialPlatform="TikTok" onClear={() => {}} />);

    expect(await screen.findByText("Remembered TikTok post")).toBeInTheDocument();
  });
});
