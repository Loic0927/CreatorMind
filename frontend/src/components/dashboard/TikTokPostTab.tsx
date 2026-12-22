"use client";

import { useCallback } from "react";
import { Session, TikTokMetricKey, getTikTokTrackedPost, refreshTikTokTrackedPost } from "@/lib/postbridge";
import { errorMessage, formatNumber, formatRate } from "@/lib/format";
import { Card, PageTitle } from "@/components/dashboard/ui";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { AnalysisPostMeta, FindingsGrid, Headline, UsualRangeCard } from "@/components/dashboard/AnalysisParts";
import { PostComparisonFeedback, PostSummarySections } from "@/components/dashboard/PostSummarySections";
import { PostCaption } from "@/components/dashboard/PostCaption";
import { summaryWaitingMessage, useAnalysisReport } from "@/lib/instagram-report";
import { formatAnalysisAge } from "../../../../shared/analysisAge";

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
  const load = useCallback((id: string) => getTikTokTrackedPost(session, id), [session]);
  const refreshPost = useCallback((id: string) => refreshTikTokTrackedPost(session, id), [session]);
  const { post, error, pending, cooldown, refresh, retry } = useAnalysisReport(trackedId, load, refreshPost);
  const analysis = post?.analysis;
  const waitingForAnalysis = analysis?.summary_status === "waiting_24h" || analysis?.summary_status === "none";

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
      {error ? (
        <Card>
          <p role="alert" className="text-sm text-muted">
            {errorMessage(error.reason, "Could not load this TikTok analysis.")}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 min-h-10 rounded-xl bg-selected px-4 text-sm font-bold text-selected-ink hover:bg-line-strong"
          >
            Retry
          </button>
        </Card>
      ) : null}
      {!post ? (
        error ? null : (
          <LoadingState label="Analyzing your post" inline />
        )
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
                <PostCaption key={post.id} value={post.caption} fallback="TikTok post" />
                <AnalysisPostMeta
                  description={`${post.published_at ? shortDate(post.published_at) : "Date unavailable"} · Video · ${formatAnalysisAge(analysis?.age_days ?? 0)}`}
                  refreshed={cooldown}
                  disabled={pending}
                  onRefresh={waitingForAnalysis ? undefined : refresh}
                />
              </div>
            </div>
            {!waitingForAnalysis ? (
              <div className="mt-5 grid grid-cols-3 gap-3">
                <Headline label="Views" value={formatNumber(post.views)} />
                <Headline label="Likes" value={formatNumber(post.likes)} />
                <Headline label="Engagement" value={formatRate(post.engagement_rate)} />
              </div>
            ) : null}
          </Card>
          {analysis && (waitingForAnalysis || analysis.summary_sections || analysis.summary) ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              {waitingForAnalysis ? (
                <p className="mt-3 text-[15px] leading-5 text-muted">
                  {summaryWaitingMessage(analysis.summary_available_at)}
                </p>
              ) : analysis.summary_sections ? (
                <PostSummarySections summary={analysis.summary_sections} />
              ) : (
                <p className="mt-3 text-[15px] leading-5 text-ink">{analysis.summary}</p>
              )}
            </Card>
          ) : null}
          {!waitingForAnalysis ? (
            <>
              {analysis?.comparable ? (
                <>
                  <FindingsGrid standsOut={analysis.stands_out} weaker={analysis.weaker} labels={metricLabels} />
                  <UsualRangeCard rows={analysis.usual_ranges} labels={metricLabels} />
                </>
              ) : (
                <Card>
                  <p className="text-sm text-muted">
                    Track at least two other TikTok posts to compare their usual ranges.
                  </p>
                </Card>
              )}
              {analysis?.comparison_feedback_status === "ready" && analysis.comparison_feedback ? (
                <PostComparisonFeedback comparison={analysis.comparison_feedback} />
              ) : pending && analysis?.comparison_feedback_status === "pending" ? (
                <PostComparisonFeedback message="Your comparison is being prepared." />
              ) : null}
              <Card>
                <h2 className="text-xl font-black">Audience comments</h2>
                <p className="mt-4 text-sm text-muted">
                  {analysis?.audience_comments.message ??
                    "TikTok Display API provides the public comment count, but not comment text."}
                </p>
              </Card>
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
