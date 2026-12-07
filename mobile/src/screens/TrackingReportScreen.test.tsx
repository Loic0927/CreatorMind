import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { getTikTokTrackedPost, getTikTokTrackedPosts, getTrackedPost, getTrackedPosts } from "../services/api";
import { TikTokTrackedPost, TrackedPost } from "../types";
import { TrackingReportScreen } from "./TrackingReportScreen";

jest.mock("../services/api", () => ({
  getTrackedPost: jest.fn(),
  getTrackedPosts: jest.fn(),
  refreshTrackedPost: jest.fn(),
  getTikTokTrackedPost: jest.fn(),
  getTikTokTrackedPosts: jest.fn(),
  refreshTikTokTrackedPost: jest.fn(),
}));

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

function tikTokPost(summary: string): TikTokTrackedPost {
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
    },
  };
}

describe("TrackingReportScreen", () => {
  it.each(["Instagram", "TikTok"] as const)(
    "shows two %s posts per row and opens the selected report",
    async (platform) => {
      const instagram = Array.from({ length: 3 }, (_, index) => {
        const post = postWithUnavailableComparison("too_early", "same_age");
        return { ...post, tracking: { id: `ig-${index}` }, media: { ...post.media, caption: `Post ${index}` } };
      });
      const tiktok = Array.from({ length: 3 }, (_, index) => ({
        ...tikTokPost("Example summary"),
        id: `tt-${index}`,
        caption: `Post ${index}`,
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
      expect(view.getByText("Post 1").props.numberOfLines).toBe(2);
      await fireEvent.press(view.getByText("Post 1"));
      expect(await view.findByText("Refresh metrics")).toBeTruthy();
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
      2,
      "Comparison unlocks once you have at least 6 other analyzed Reels to compare against. You have 2 so far — track 4 more.",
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

  it("shows the summary availability in local time and waits for comparisons", async () => {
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
      await view.findByText(`Your summary will be ready 24 hours after this post was published (around ${localTime}).`),
    ).toBeTruthy();
    expect(await view.findByText("This comparison will appear after the summary is ready.")).toBeTruthy();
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
        hashtags_note: "No preferred hashtags are set.",
        comments_note: "Comment text is unavailable.",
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

  it("keeps the pending summary message unchanged", async () => {
    const post = postWithUnavailableComparison("too_early", "same_age", { summary_status: "pending" });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);

    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    await waitFor(() => expect(view.getByText("Your summary is being prepared.")).toBeTruthy());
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

  it("prefers the shared structured Summary for TikTok while background generation runs", async () => {
    const post = tikTokPost("Legacy summary.");
    if (!post.analysis) throw new Error("Missing analysis fixture.");
    post.analysis.summary_status = "pending";
    post.analysis.summary_sections = {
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
    };
    jest.mocked(getTikTokTrackedPost).mockResolvedValueOnce(post);

    const view = await render(
      <TrackingReportScreen accessToken="token" initialTikTok={post} initialPlatform="TikTok" />,
    );
    expect(await view.findByText("Sharing was the clearest signal.")).toBeTruthy();
    expect(view.getByText("The format may be easy to pass along.")).toBeTruthy();
    expect(view.getByText("Key insights")).toBeTruthy();
    expect(view.queryByText("Legacy summary.")).toBeNull();
    expect(view.getByText("Track at least two other TikTok posts to compare their usual ranges.")).toBeTruthy();
  });
});
