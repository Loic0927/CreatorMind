"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Session,
  TikTokMetricKey,
  TikTokTrackedPost,
  getTikTokTrackedPost,
  refreshTikTokTrackedPost,
} from "@/lib/postbridge";
import { errorMessage, formatNumber, formatRate } from "@/lib/format";
import { Card, PageTitle } from "@/components/dashboard/ui";
import { FindingsGrid, Headline, UsualRangeCard } from "@/components/dashboard/AnalysisParts";
import { PostSummarySections } from "@/components/dashboard/PostSummarySections";
import { scheduleFeedbackRefresh } from "@/lib/instagram-report";

const SUMMARY_POLL_INTERVAL_MS = 5_000;

const metricLabels: Record<TikTokMetricKey, string> = {
  views: "Views",
  likes: "Likes",
  engagement_rate: "Engagement",
  shares: "Shares",
  comments: "Comments",
};
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function TikTokPostTab({
  session,
  trackedId,
  onBack,
}: {
  session: Session;
  trackedId: string;
  onBack: () => void;
}) {
  const [post, setPost] = useState<TikTokTrackedPost | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const load = useCallback(() => {
    setError("");
    getTikTokTrackedPost(session, trackedId)
      .then(setPost)
      .catch((reason) => setError(errorMessage(reason, "Could not load TikTok post.")));
  }, [session, trackedId]);
  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    if (refreshing || cooldown) return;
    setRefreshing(true);
    setError("");
    try {
      setPost(await refreshTikTokTrackedPost(session, trackedId));
      setCooldown(true);
      window.setTimeout(() => setCooldown(false), 60_000);
    } catch (reason) {
      setError(errorMessage(reason, "Could not refresh TikTok metrics."));
    } finally {
      setRefreshing(false);
    }
  };

  const analysis = post?.analysis;
  const summaryPending = analysis?.summary_status === "pending";
  useEffect(() => {
    if (!summaryPending || refreshing || post?.id !== trackedId) return;
    return scheduleFeedbackRefresh(
      SUMMARY_POLL_INTERVAL_MS,
      () => getTikTokTrackedPost(session, trackedId),
      setPost,
      (updated) => (updated.analysis?.summary_status === "pending" ? SUMMARY_POLL_INTERVAL_MS : null),
      60,
    );
  }, [post?.id, refreshing, session, summaryPending, trackedId]);

  return (
    <section className="mx-auto w-full max-w-[720px]">
      <div className="mb-5 flex items-center justify-between gap-3 md:mb-7">
        <PageTitle>TikTok</PageTitle>
        <button
          onClick={onBack}
          className="min-h-10 rounded-xl bg-selected px-4 text-sm font-bold text-selected-ink hover:bg-line-strong"
        >
          Back
        </button>
      </div>
      {error && post ? <p className="mb-3 text-sm text-muted">{error}</p> : null}
      {error && !post ? (
        <Card>{error}</Card>
      ) : !post ? (
        <Card>Loading TikTok post…</Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="flex gap-4">
              {post.thumbnail_url ? (
                <img
                  src={post.thumbnail_url}
                  alt=""
                  className="h-[104px] w-[104px] shrink-0 rounded-2xl object-cover"
                />
              ) : (
                <div className="h-[104px] w-[104px] shrink-0 rounded-2xl bg-line-strong" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate text-[17px] font-black lg:text-lg">{post.caption || "TikTok post"}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {post.published_at ? shortDate(post.published_at) : "Date unavailable"} · Video ·{" "}
                  {analysis?.age_days ?? 0} days
                </p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={refreshing || cooldown}
                  className="-ml-3 mt-auto flex min-h-11 w-fit items-end px-3 pb-0 text-[13px] font-semibold text-primary disabled:opacity-50"
                >
                  {refreshing ? "Refreshing…" : cooldown ? "Refreshed" : "Refresh metrics"}
                </button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              <Headline label="Views" value={formatNumber(post.views)} />
              <Headline label="Likes" value={formatNumber(post.likes)} />
              <Headline label="Engagement" value={formatRate(post.engagement_rate)} />
            </div>
          </Card>
          {analysis?.summary_sections || analysis?.summary ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              {analysis.summary_sections ? (
                <PostSummarySections
                  summary={analysis.summary_sections}
                  pendingLabel={summaryPending ? "Analyzing video content…" : undefined}
                />
              ) : (
                <p className="mt-3 text-[15px] leading-5 text-ink">{analysis.summary}</p>
              )}
            </Card>
          ) : null}
          {analysis?.comparable ? (
            <>
              <FindingsGrid standsOut={analysis.stands_out} weaker={analysis.weaker} labels={metricLabels} />
              <UsualRangeCard rows={analysis.usual_ranges} labels={metricLabels} />
            </>
          ) : (
            <Card>
              <p className="text-sm text-muted">Track at least two other TikTok posts to compare their usual ranges.</p>
            </Card>
          )}
          <Card>
            <h2 className="text-xl font-black">Audience comments</h2>
            <p className="mt-4 text-sm leading-5 text-muted">
              {analysis?.audience_comments.message ??
                "TikTok Display API provides the public comment count, but not comment text."}
            </p>
          </Card>
        </div>
      )}
    </section>
  );
}
