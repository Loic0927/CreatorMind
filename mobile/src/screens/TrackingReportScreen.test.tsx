import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import {
  getTikTokTrackedPost,
  getTikTokTrackedPosts,
  getTrackedPost,
  getTrackedPosts,
  refreshTikTokTrackedPost,
  refreshTrackedPost,
} from "../services/api";
import { TikTokTrackedPost, TrackedPost } from "../types";
import { TrackingReportScreen } from "./TrackingReportScreen";

jest.mock("../services/api", () => ({
  ApiError: class ApiError extends Error {},
  getTrackedPost: jest.fn(),
  getTrackedPosts: jest.fn(),
  refreshTrackedPost: jest.fn(),
  getTikTokTrackedPost: jest.fn(),
  getTikTokTrackedPosts: jest.fn(),
  refreshTikTokTrackedPost: jest.fn(),
}));

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.mocked(getTrackedPost).mockReset();
  jest.mocked(refreshTrackedPost).mockReset();
  jest.mocked(getTikTokTrackedPost).mockReset();
  jest.mocked(refreshTikTokTrackedPost).mockReset();
  jest.clearAllMocks();
});

function postWithUnavailableComparison(
  reason: "too_early" | "too_few_posts" | null,
  comparisonBasis: "same_age" | "lifetime",
  analysisOverrides: Partial<NonNullable<TrackedPost["analysis"]>> = {},
): TrackedPost {
  return {
    tracking: { id: "tracked-post" },
    media: {
      id: "media",
      instagram_media_id: "instagram-media",
      media_type: "IMAGE",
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

function tikTokPost(
  summary: string,
  overrides: Partial<NonNullable<TikTokTrackedPost["analysis"]>> = {},
): TikTokTrackedPost {
  return {
    id: "tiktok-tracked-post",
    video_id: "video-id",
    caption: "A tracked TikTok",
    published_at: "2026-11-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
    views: 1200,
    likes: 80,
    comments: 4,
    shares: 3,
    engagement_rate: 7.25,
    analysis: {
      comparable: false,
      comparable_count: 1,
      summary,
      stands_out: [],
      weaker: [],
      usual_ranges: [],
      age_days: 30,
      media_format: "Video",
      audience_comments: {
        state: "unavailable",
        message: "TikTok comment text is unavailable.",
      },
      ...overrides,
    },
  };
}

const tiktokComparison = {
  verdict: "mixed",
  overview: "Views and likes moved differently.",
  strengths: [{ fact_id: "comparison_rows", statement: "Views were above the usual range." }],
  weaknesses: [{ fact_id: "comparison_rows", statement: "Likes were below the usual range." }],
  audience_reaction: "TikTok Display API provides the public comment count, but not comment text.",
  improvements: [{ fact_id: "comparison_rows", statement: "Try the structure of a higher-like post." }],
  next_test: "Compare likes on the next video.",
} satisfies NonNullable<NonNullable<TikTokTrackedPost["analysis"]>["comparison_feedback"]>;
const tiktokSummary = "The existing Summary stays visible.";
function tiktokComparisonPost(status: "ready" | "pending" | "none"): TikTokTrackedPost {
  return tikTokPost(tiktokSummary, {
    comparable: true,
    comparable_count: 2,
    summary_status: "ready",
    comparison_feedback_status: status,
    comparison_feedback: status === "ready" ? tiktokComparison : null,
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
  });
}

const missingComparison = postWithUnavailableComparison(null, "lifetime", {
  comparable: true,
  comparable_count: 8,
  summary_status: "ready",
  comparison_feedback_status: "pending",
});

describe("TrackingReportScreen", () => {
  it("shows the TikTok post and hides report data until the 24-hour mark", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-01T23:00:00Z"));
    const post = tikTokPost("", {
      summary_status: "waiting_24h",
      summary_available_at: "2026-11-02T00:00:00Z",
      summary_sections: null,
      age_days: 0,
    });
    jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(post);
    const view = await render(
      <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
    );

    expect(view.getByText(/Your analysis will be available 24 hours/)).toBeTruthy();
    expect(view.getByText("A tracked TikTok")).toBeTruthy();
    expect(view.queryByText((1200).toLocaleString())).toBeNull();
    expect(view.queryByText("Usual range")).toBeNull();
    expect(view.queryByText("Audience comments")).toBeNull();
    expect(view.queryByText("Refresh metrics")).toBeNull();
    expect(refreshTikTokTrackedPost).not.toHaveBeenCalled();
  });

  it.each(["ready", "none"] as const)(
    "renders the %s TikTok comparison without refreshing or polling",
    async (status) => {
      jest.useFakeTimers();
      const post = tiktokComparisonPost(status);
      jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(post);
      const view = await render(
        <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
      );

      expect(view.getByText(tiktokSummary)).toBeTruthy();
      expect(view.getByText("Usual range")).toBeTruthy();
      if (status === "ready") {
        for (const text of [
          "How this post compares",
          "Mixed",
          tiktokComparison.overview,
          "Strengths",
          "Needs work",
          "Audience reaction",
          tiktokComparison.audience_reaction,
          "What to improve",
          "Next test",
        ]) {
          expect(view.getByText(text)).toBeTruthy();
        }
      } else {
        expect(view.queryByText("How this post compares")).toBeNull();
      }
      await act(() => jest.advanceTimersByTimeAsync(300_000));
      expect(getTikTokTrackedPost).toHaveBeenCalledTimes(1);
      expect(refreshTikTokTrackedPost).not.toHaveBeenCalled();
      expect(view.queryByRole("alert")).toBeNull();
    },
  );

  it.each(["ready", "none"] as const)(
    "refreshes pending TikTok feedback once and stops polling at %s",
    async (status) => {
      jest.useFakeTimers();
      const post = tiktokComparisonPost("pending");
      jest
        .mocked(getTikTokTrackedPost)
        .mockResolvedValueOnce(post)
        .mockResolvedValueOnce(post)
        .mockResolvedValueOnce(tiktokComparisonPost(status));
      jest.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce(
        tikTokPost("Updating the summary.", {
          summary_status: "pending",
          comparison_feedback_status: "none",
          comparison_feedback: null,
        }),
      );

      const view = await render(
        <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
      );
      expect(refreshTikTokTrackedPost).toHaveBeenCalledWith("token", post.id);
      expect(view.getByText(tiktokSummary)).toBeTruthy();
      expect(view.getByText("Usual range")).toBeTruthy();
      expect(view.getByText("Your comparison is being prepared.")).toBeTruthy();
      expect(view.queryByText("Updating the summary.")).toBeNull();

      await act(() => jest.advanceTimersByTimeAsync(10_000));
      expect(view.queryByText("Your comparison is being prepared.")).toBeNull();
      expect(view.queryByText("How this post compares") !== null).toBe(status === "ready");
      await act(() => jest.advanceTimersByTimeAsync(300_000));
      expect(getTikTokTrackedPost).toHaveBeenCalledTimes(3);
      expect(refreshTikTokTrackedPost).toHaveBeenCalledTimes(1);
      expect(view.queryByRole("alert")).toBeNull();
    },
  );

  it.each(["Instagram", "TikTok"] as const)(
    "shows two %s posts per row and opens the selected report",
    async (platform) => {
      const instagram = Array.from({ length: 3 }, (_, index) => {
        const post = postWithUnavailableComparison("too_early", "same_age");
        return {
          ...post,
          tracking: { id: `ig-${index}` },
          media: { ...post.media, caption: `Post ${index} #cardtag` },
        };
      });
      const tiktok = Array.from({ length: 3 }, (_, index) => ({
        ...tikTokPost("Example summary"),
        id: `tt-${index}`,
        caption: `Post ${index} #cardtag`,
      }));
      if (platform === "Instagram") {
        jest.mocked(getTrackedPosts).mockResolvedValueOnce({ items: instagram });
        jest.mocked(getTrackedPost).mockResolvedValueOnce(instagram[1]);
      } else {
        jest.mocked(getTikTokTrackedPosts).mockResolvedValueOnce({ items: tiktok });
        jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(tiktok[1]);
      }
      const view = await render(<TrackingReportScreen accessToken="token" initialPlatform={platform} />);
      const rows = await view.findAllByTestId("analyze-post-row");
      expect(rows).toHaveLength(2);
      expect(rows[0]).toContainElement(view.getByText("Post 1"));
      expect(rows[1]).toContainElement(view.getByText("Post 2"));
      expect(view.getAllByText("Engagement")).toHaveLength(3);
      expect(view.getAllByText("Likes")).toHaveLength(3);
      expect(view.getAllByText(platform === "Instagram" ? "Reach" : "Views")).toHaveLength(3);
      expect(view.getByText("Post 1")).toHaveProp("numberOfLines", 1);
      expect(view.getByText("Post 1")).toHaveProp("ellipsizeMode", "tail");
      expect(view.getAllByText("Likes")[1].parent?.parent).toHaveStyle({ marginTop: "auto" });
      expect(view.queryByText(/#cardtag/)).toBeNull();
      await fireEvent.press(view.getByText("Post 1"));
      expect(await view.findByText("#cardtag")).toBeTruthy();
      const refresh = view.getByRole("button", { name: "Refresh metrics" });
      expect(refresh.parent).toContainElement(view.getByText(/· (Image|Video) ·/));
      expect(platform === "Instagram" ? getTrackedPost : getTikTokTrackedPost).toHaveBeenCalledWith(
        "token",
        platform === "Instagram" ? "ig-1" : "tt-1",
      );
    },
  );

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
      jest.mocked(getTrackedPost).mockResolvedValueOnce(post);
      const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);
      expect(await view.findByText(message)).toBeTruthy();
      expect(view.queryByText("How this post compares")).toBeNull();
    },
  );

  it("shows when Instagram analysis unlocks in local time and hides report data", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-01T23:00:00Z"));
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
    });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);
    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);
    expect(
      await view.findByText(
        `Your analysis will be available 24 hours after this post was published (around ${localTime}).`,
      ),
    ).toBeTruthy();
    expect(view.getByText("A tracked post")).toBeTruthy();
    for (const label of [
      "Reach",
      "Engagement rate",
      "Usual range",
      "How this post compares",
      "Audience comments",
      "Refresh metrics",
    ]) {
      expect(view.queryByText(label)).toBeNull();
    }
  });

  it("shows structured summary and comparison cards with a verdict", async () => {
    const post = postWithUnavailableComparison(null, "lifetime", {
      comparable: true,
      comparable_count: 6,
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
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);
    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);
    expect(await view.findByText("Mixed")).toBeTruthy();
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
      "Share-driven",
      "Audience comments",
      "The format may be easy to pass along.",
      "Saves were below the usual range.",
    ]) {
      expect(view.getByText(label)).toBeTruthy();
    }
  });

  it("opens a ready summary without comparison feedback without refreshing", async () => {
    const post = postWithUnavailableComparison("too_few_posts", "lifetime", { summary_status: "ready" });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);
    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    expect(await view.findByText("A tracked post")).toBeTruthy();
    expect(view.queryByText("Avg. watch / Completion (est.)")).toBeNull();
    expect(refreshTrackedPost).not.toHaveBeenCalled();
  });

  it("shows video watch estimates above one hundred percent with a replay note", async () => {
    const post = postWithUnavailableComparison(null, "lifetime", {
      summary_status: "ready",
      media_format: "Reel",
      video_watch: {
        average_watch_seconds: 37.5,
        duration_seconds: 30,
        estimated_watch_pct: 125,
        includes_replays: true,
      },
    });
    post.media.media_type = "REELS";
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);
    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    expect(await view.findByText("Avg. watch / Completion (est.)")).toBeTruthy();
    expect(view.getByText("37.5 s / 30 s · 125% · Includes replays")).toBeTruthy();
  });

  it("polls a pending summary without refreshing, even if comparison becomes pending later", async () => {
    jest.useFakeTimers();
    const post = postWithUnavailableComparison("too_early", "same_age", {
      summary_status: "pending",
      comparison_feedback_status: "pending",
    });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post).mockResolvedValueOnce(missingComparison);

    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    expect(view.getByRole("progressbar", { name: "Analyzing your post" })).toBeTruthy();
    expect(view.queryByText("A tracked post")).toBeNull();
    expect(view.queryByText("Summary")).toBeNull();
    expect(refreshTrackedPost).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTimeAsync(5_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(2);
    expect(refreshTrackedPost).not.toHaveBeenCalled();
  });

  it("refreshes an initially pending comparison once and starts polling after the POST returns", async () => {
    jest.useFakeTimers();
    const ready = postWithUnavailableComparison(null, "lifetime", {
      comparable: true,
      summary_status: "ready",
      comparison_feedback_status: "ready",
    });
    jest
      .mocked(getTrackedPost)
      .mockResolvedValueOnce(missingComparison)
      .mockResolvedValueOnce(missingComparison)
      .mockResolvedValueOnce(ready);
    let finishRefresh: (post: TrackedPost) => void = () => {};
    jest.mocked(refreshTrackedPost).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRefresh = resolve;
        }),
    );

    const view = await render(<TrackingReportScreen accessToken="token" initial={missingComparison} />);

    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
    expect(refreshTrackedPost).toHaveBeenCalledWith("token", "tracked-post");
    await act(() => jest.advanceTimersByTimeAsync(10_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(1);
    await act(async () => finishRefresh(missingComparison));
    await act(() => jest.advanceTimersByTimeAsync(4_999));
    expect(getTrackedPost).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(getTrackedPost).toHaveBeenCalledTimes(2);
    expect(view.getByRole("progressbar", { name: "Analyzing your post" })).toBeTruthy();
    await act(() => jest.advanceTimersByTimeAsync(5_000));
    expect(getTrackedPost).toHaveBeenCalledTimes(3);
    expect(view.getByText("A tracked post")).toBeTruthy();
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["timeout", "Analysis timed out after 5 minutes."],
    ["POST failure", "Could not start comparison."],
  ])("offers Retry after a comparison %s and refreshes once more", async (failure, message) => {
    jest.useFakeTimers();
    jest.mocked(getTrackedPost).mockResolvedValue(missingComparison);
    const refresh = jest.mocked(refreshTrackedPost);
    if (failure === "timeout") refresh.mockResolvedValueOnce(missingComparison);
    else refresh.mockRejectedValueOnce(new Error(message));
    refresh.mockResolvedValueOnce(missingComparison);

    const view = await render(<TrackingReportScreen accessToken="token" initial={missingComparison} />);
    if (failure === "timeout") await act(() => jest.advanceTimersByTimeAsync(5 * 60_000));

    expect(view.getByRole("alert")).toHaveTextContent(message);
    expect(refreshTrackedPost).toHaveBeenCalledTimes(1);
    const previousReads = jest.mocked(getTrackedPost).mock.calls.length;
    await fireEvent.press(view.getByRole("button", { name: "Retry" }));
    expect(getTrackedPost).toHaveBeenCalledTimes(previousReads + 1);
    expect(refreshTrackedPost).toHaveBeenCalledTimes(2);
    expect(view.queryByRole("alert")).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(10_000));
    expect(refreshTrackedPost).toHaveBeenCalledTimes(2);
  });

  it("shows TikTok's unlabelled backend summary as original text", async () => {
    const summary = "This TikTok has strong views but its comment rate is below the usual range.";
    const post = tikTokPost(summary);
    jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(post);

    const view = await render(
      <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
    );

    await waitFor(() => expect(view.getByText(summary)).toBeTruthy());
    expect(view.queryByText("Diagnosis")).toBeNull();
  });

  it("shows TikTok summaries in six sections when the API supplies the labelled shape", async () => {
    const post = tikTokPost(
      "Diagnosis: Views are strong. Evidence: Shares are above the usual range. Hypothesis: The opening held attention. Experiment: Repeat the opening with one new topic. Measure: Compare views and shares. Do not change: Keep the video length stable.",
    );
    jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(post);

    const view = await render(
      <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
    );

    await waitFor(() => expect(view.getByText("Diagnosis")).toBeTruthy());
    expect(view.getByText("Evidence")).toBeTruthy();
    expect(view.getByText("Hypothesis")).toBeTruthy();
    expect(view.getByText("Experiment")).toBeTruthy();
    expect(view.getByText("Measure")).toBeTruthy();
    expect(view.getByText("Do not change")).toBeTruthy();
  });

  it("shows the structured TikTok summary only after generation finishes", async () => {
    jest.useFakeTimers();
    const post = tikTokPost("Legacy summary.");
    if (!post.analysis) throw new Error("Missing analysis fixture.");
    const summary = {
      verdict: "Sharing was the clearest signal.",
      post_type: "share_driven" as const,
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
      improve: [
        {
          fact_id: "caption_signals",
          statement:
            'Shorten "This is a long caption about every step needed to set up the camera and prepare the room before recording the opening shot" before the call to action.',
        },
      ],
      next_test: "Test an earlier payoff and compare average watch time.",
    };
    jest
      .mocked(getTikTokTrackedPost)
      .mockResolvedValueOnce({
        ...post,
        analysis: { ...post.analysis, summary_status: "pending", summary_sections: summary },
      })
      .mockResolvedValueOnce({
        ...post,
        analysis: { ...post.analysis, summary_status: "ready", summary_sections: summary },
      });
    jest.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce({
      ...post,
      analysis: { ...post.analysis, summary_status: "pending", summary_sections: summary },
    });

    const view = await render(
      <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
    );
    expect(view.getByRole("progressbar", { name: "Analyzing your post" })).toBeTruthy();
    expect(view.queryByText("Sharing was the clearest signal.")).toBeNull();
    expect(refreshTikTokTrackedPost).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTimeAsync(5_000));

    expect(view.getByText("Sharing was the clearest signal.")).toBeTruthy();
    expect(view.getByText("The format may be easy to pass along.")).toBeTruthy();
    expect(view.getByText("Key insights")).toBeTruthy();
    expect(view.queryByText("Legacy summary.")).toBeNull();
    expect(view.queryByRole("progressbar")).toBeNull();
    expect(view.queryByText("Analyzing video content…")).toBeNull();
    expect(view.getByText(/Shorten "This is a long caption.*…" before the call to action\./)).toBeTruthy();
    expect(view.getByText("Track at least two other TikTok posts to compare their usual ranges.")).toBeTruthy();
  });

  it.each(["Instagram", "TikTok"] as const)(
    "replaces the %s report during Refresh and offers Retry",
    async (platform) => {
      const failure = new Error("Could not update the analysis.");
      const instagram = postWithUnavailableComparison("too_early", "same_age");
      const tiktok = tikTokPost("Original TikTok summary.");
      let failRefresh = () => {};
      if (platform === "Instagram") {
        jest.mocked(getTrackedPost).mockResolvedValueOnce(instagram);
        jest
          .mocked(refreshTrackedPost)
          .mockImplementationOnce(
            () =>
              new Promise((_, reject) => {
                failRefresh = () => reject(failure);
              }),
          )
          .mockResolvedValueOnce({ ...instagram, media: { ...instagram.media, caption: "Updated report" } });
      } else {
        jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(tiktok);
        jest
          .mocked(refreshTikTokTrackedPost)
          .mockImplementationOnce(
            () =>
              new Promise((_, reject) => {
                failRefresh = () => reject(failure);
              }),
          )
          .mockResolvedValueOnce({ ...tiktok, caption: "Updated report" });
      }

      const view = await render(
        <TrackingReportScreen
          accessToken="token"
          initial={platform === "Instagram" ? instagram : undefined}
          initialTikTok={platform === "TikTok" ? tiktok : undefined}
          initialPlatform={platform}
        />,
      );
      await fireEvent.press(view.getByText("Refresh metrics"));

      expect(view.getByRole("progressbar", { name: "Analyzing your post" })).toBeTruthy();
      expect(view.queryByText("Refresh metrics")).toBeNull();
      expect(view.queryByText(platform === "Instagram" ? instagram.media.caption : tiktok.caption)).toBeNull();
      await act(async () => failRefresh());
      expect(view.getByRole("alert")).toHaveTextContent(failure.message);
      expect(view.queryByRole("progressbar")).toBeNull();

      await fireEvent.press(view.getByRole("button", { name: "Retry" }));
      expect(await view.findByText("Updated report")).toBeTruthy();
      expect(view.queryByRole("alert")).toBeNull();
    },
  );
});
