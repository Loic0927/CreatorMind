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
  reason: "too_early" | "too_few_posts",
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
      comparison_basis: comparisonBasis,
      not_comparable_reason: reason,
      summary: null,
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
  it.each(["Instagram", "TikTok"] as const)("shows two %s posts per row and opens the selected report", async (platform) => {
    const instagram = Array.from({ length: 3 }, (_, index) => {
      const post = postWithUnavailableComparison("too_early", "same_age");
      return { ...post, tracking: { id: `ig-${index}` }, media: { ...post.media, caption: `Post ${index}` } };
    });
    const tiktok = Array.from({ length: 3 }, (_, index) => ({
      ...tikTokPost("Example summary"), id: `tt-${index}`, caption: `Post ${index}`,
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
      "token", platform === "Instagram" ? "ig-1" : "tt-1",
    );
  });

  it.each([
    ["too_early", "same_age", "Too early to compare — check back later."],
    ["too_few_posts", "lifetime", "Track more posts in this format to compare."],
  ] as const)("shows the neutral %s comparison message", async (reason, comparisonBasis, message) => {
    const post = postWithUnavailableComparison(reason, comparisonBasis);
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);

    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    await waitFor(() => expect(view.getByText(message)).toBeTruthy());
  });

  it("shows a parsed summary in six labelled sections", async () => {
    const post = postWithUnavailableComparison("too_few_posts", "lifetime", {
      summary:
        "Diagnosis: Views are strong. Evidence: Comments are below the usual range. Hypothesis: A clear opening may attract viewers. Experiment: Keep the opening and ask one question. Measure: Compare comments on the next post. Do not change: Keep the topic stable.",
    });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);

    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    await waitFor(() => expect(view.getByText("Diagnosis")).toBeTruthy());
    expect(view.getByText("Evidence")).toBeTruthy();
    expect(view.getByText("Hypothesis")).toBeTruthy();
    expect(view.getByText("Experiment")).toBeTruthy();
    expect(view.getByText("Measure")).toBeTruthy();
    expect(view.getByText("Do not change")).toBeTruthy();
  });

  it("falls back to the original text when the summary cannot be parsed", async () => {
    const summary = "This is a legacy summary without labelled sections.";
    const post = postWithUnavailableComparison("too_few_posts", "lifetime", { summary });
    jest.mocked(getTrackedPost).mockResolvedValueOnce(post);

    const view = await render(<TrackingReportScreen accessToken="token" initial={post} />);

    await waitFor(() => expect(view.getByText(summary)).toBeTruthy());
    expect(view.queryByText("Diagnosis")).toBeNull();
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
});
