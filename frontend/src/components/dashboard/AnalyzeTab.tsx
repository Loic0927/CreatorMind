"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  Session,
  TikTokTrackedPost,
  TrackedPost,
  getTikTokTrackedPosts,
  getTrackedPost,
  getTrackedPosts,
  grantAIProcessingConsent,
  refreshTrackedPost,
} from "@/lib/postbridge";
import { AiConsentDialog } from "@/components/dashboard/AiConsentDialog";
import { errorMessage, formatNumber, formatRate } from "@/lib/format";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { DashboardPlatform, PlatformNavigator } from "@/components/dashboard/PlatformNavigator";
import { Card, ErrorBanner, Metric, PageTitle } from "@/components/dashboard/ui";
import { FindingsGrid, Headline, UsualRangeCard } from "@/components/dashboard/AnalysisParts";
import { FeedbackBlock, PostSummarySections } from "@/components/dashboard/PostSummarySections";
import {
  comparisonUnavailableMessage,
  summaryWaitingMessage,
  useAnalysisReport,
  verdictLabels,
} from "@/lib/instagram-report";

const deletedMediaCodes = ["media_not_found", "instagram_media_unavailable"];
const backButton = "min-h-10 rounded-xl bg-selected px-4 text-sm font-bold text-selected-ink hover:bg-line-strong";
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const cover = (post: TrackedPost) => post.media.thumbnail_url || post.media.media_url;
export function AnalyzeTab({
  session,
  initialId,
  initialPlatform = "Instagram",
  onOpen,
  onClear,
  onPlatformChange,
  detailTitle = "Analyze",
}: {
  session: Session;
  initialId?: string;
  initialPlatform?: DashboardPlatform;
  onOpen?: (id: string) => void;
  onClear: () => void;
  onPlatformChange?: (platform: DashboardPlatform) => void;
  detailTitle?: string;
}) {
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [tikTokPosts, setTikTokPosts] = useState<TikTokTrackedPost[]>([]);
  const [platform, setPlatform] = useState<DashboardPlatform>(initialPlatform);
  const [routeId, setRouteId] = useState(initialId);
  const [selectedId, setSelectedId] = useState(initialId ?? "");
  const [loading, setLoading] = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState("");

  if (routeId !== initialId) {
    setRouteId(initialId);
    setSelectedId(initialId ?? "");
    setShowComments(false);
    setConsentDialogOpen(false);
    setError("");
    if (!initialId) setLoading(true);
  }

  const load = useCallback((id: string) => getTrackedPost(session, id), [session]);
  const refresh = useCallback((id: string) => refreshTrackedPost(session, id), [session]);
  const showConsentError = useCallback((reason: unknown) => {
    if (reason instanceof ApiError && reason.code === "consent_required") setConsentDialogOpen(true);
  }, []);
  const report = useAnalysisReport(selectedId, load, refresh, showConsentError);
  const { post, cooldown } = report;
  const reason = report.error?.reason;
  const deleted = reason instanceof ApiError && deletedMediaCodes.includes(reason.code);
  const needsConsent = reason instanceof ApiError && reason.code === "consent_required";

  useEffect(() => {
    if (selectedId) return;
    let active = true;
    void Promise.all([getTrackedPosts(session), getTikTokTrackedPosts(session).catch(() => ({ items: [] }))])
      .then(([instagram, tikTok]) => {
        if (!active) return;
        setPosts(instagram.items);
        setTikTokPosts(
          [...tikTok.items].sort(
            (left, right) =>
              new Date(right.published_at ?? right.created_at).getTime() -
              new Date(left.published_at ?? left.created_at).getTime(),
          ),
        );
        setError("");
      })
      .catch((reason) => {
        if (active) setError(errorMessage(reason, "Couldn't load posts."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, session]);

  const choose = (id: string) => {
    setError("");
    setShowComments(false);
    setSelectedId(id);
    onOpen?.(id);
  };

  const back = () => {
    setSelectedId("");
    setConsentDialogOpen(false);
    setError("");
    setLoading(true);
    onClear();
  };

  const changePlatform = (nextPlatform: DashboardPlatform) => {
    setPlatform(nextPlatform);
    onPlatformChange?.(nextPlatform);
    setShowComments(false);
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    setError("");
    try {
      await grantAIProcessingConsent(session);
      setConsentDialogOpen(false);
      report.refresh();
    } catch (reason) {
      setError(errorMessage(reason, "Could not save AI processing consent."));
    } finally {
      setSavingConsent(false);
    }
  };

  const analysis = post?.analysis;
  const summary = analysis?.summary_sections;
  const comparison = analysis?.summary_status === "ready" ? analysis.comparison_feedback : null;

  if (!selectedId) {
    return (
      <section className="mx-auto w-full lg:w-4/5">
        <PlatformNavigator value={platform} onChange={changePlatform} className="mb-5 md:mb-7" />
        <ErrorBanner message={error} />
        {loading ? (
          <Card>Loading tracked posts…</Card>
        ) : platform === "TikTok" && tikTokPosts.length ? (
          <div className="grid gap-5 md:grid-cols-2">
            {tikTokPosts.map((item) => (
              <button key={item.id} onClick={() => onOpen?.(`tiktok:${item.id}`)} className="text-left">
                <div className="h-full rounded-3xl border border-line bg-surface p-5 shadow-soft md:p-6">
                  {item.thumbnail_url ? (
                    <img
                      alt="TikTok post"
                      src={item.thumbnail_url}
                      className="mb-4 aspect-video w-full rounded-2xl object-cover"
                    />
                  ) : (
                    <div className="mb-4 aspect-video w-full rounded-2xl bg-selected" />
                  )}
                  <p className="line-clamp-2 font-bold">{item.caption || "TikTok post"}</p>
                  <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                    <Metric label="Likes" value={item.likes ?? undefined} />
                    <Metric label="Views" value={item.views ?? undefined} />
                    <Metric
                      label="Engagement"
                      value={item.engagement_rate == null ? undefined : formatRate(item.engagement_rate)}
                    />
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : platform === "TikTok" ? (
          <Card>Track a TikTok post first.</Card>
        ) : posts.length ? (
          <div className="grid gap-5 md:grid-cols-2">
            {posts.map((item) => (
              <button key={item.tracking.id} onClick={() => choose(item.tracking.id)} className="text-left">
                <div className="h-full rounded-3xl border border-line bg-surface p-5 shadow-soft md:p-6">
                  {cover(item) ? (
                    <img
                      alt="Instagram post"
                      src={cover(item)}
                      className="mb-4 aspect-video w-full rounded-2xl object-cover"
                    />
                  ) : (
                    <div className="mb-4 aspect-video w-full rounded-2xl bg-selected" />
                  )}
                  <p className="line-clamp-2 font-bold">{item.media.caption || "Instagram post"}</p>
                  <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                    <Metric label="Likes" value={item.latest?.likes} />
                    <Metric label="Reach" value={item.latest?.reach} />
                    <Metric
                      label="Engagement"
                      value={item.latest?.engagement_rate == null ? undefined : formatRate(item.latest.engagement_rate)}
                    />
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <Card>Track an Instagram post first.</Card>
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-[720px]">
      <div className="mb-5 flex items-center justify-between gap-3 md:mb-7">
        <PageTitle>{detailTitle}</PageTitle>
        <button onClick={back} className={backButton}>
          Back
        </button>
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {report.error ? (
        <Card>
          <p role="alert" className="text-sm text-muted">
            {deleted
              ? "This post is no longer available on Instagram."
              : errorMessage(reason, "Couldn't load this analysis.")}
          </p>
          <button
            type="button"
            onClick={needsConsent ? () => setConsentDialogOpen(true) : report.retry}
            className={`mt-5 ${backButton}`}
          >
            Retry
          </button>
        </Card>
      ) : !post ? (
        <LoadingState label="Analyzing your post" inline />
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="flex gap-4">
              {cover(post) ? (
                <img
                  alt="Post cover"
                  src={cover(post)}
                  className="h-[104px] w-[104px] shrink-0 rounded-2xl object-cover"
                />
              ) : (
                <div className="h-[104px] w-[104px] shrink-0 rounded-2xl bg-line-strong" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate text-[17px] font-black lg:text-lg">{post.media.caption || "Instagram post"}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {shortDate(post.media.published_at)} · {analysis?.media_format ?? "Post"} · {analysis?.age_days ?? 0}{" "}
                  days
                </p>
                <button
                  onClick={report.refresh}
                  disabled={cooldown}
                  className="-ml-3 mt-auto flex min-h-11 w-fit items-end px-3 pb-0 text-[13px] font-semibold text-primary disabled:opacity-50"
                >
                  {cooldown ? "Refreshed" : "Refresh metrics"}
                </button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              <Headline label="Reach" value={formatNumber(post.latest?.reach)} />
              <Headline label="Views" value={formatNumber(post.latest?.views)} />
              <Headline label="Engagement" value={formatRate(post.latest?.engagement_rate)} />
            </div>
          </Card>

          {analysis && (summary || analysis.summary_status === "waiting_24h") ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              {summary ? (
                <PostSummarySections summary={summary} />
              ) : (
                <p className="mt-3 text-[15px] leading-5 text-muted">
                  {summaryWaitingMessage(analysis.summary_available_at)}
                </p>
              )}
            </Card>
          ) : null}

          {analysis?.comparable && analysis.usual_ranges.length > 0 ? (
            <>
              <FindingsGrid standsOut={analysis.stands_out} weaker={analysis.weaker} />
              <UsualRangeCard rows={analysis.usual_ranges} />
            </>
          ) : !analysis?.comparable ? (
            <Card>
              <p className="text-sm text-muted">{comparisonUnavailableMessage(analysis)}</p>
            </Card>
          ) : null}

          {analysis?.comparable ? (
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-black">How this post compares</h2>
                {comparison ? (
                  <span className="rounded-full bg-selected px-3 py-1 text-xs font-black text-selected-ink">
                    {verdictLabels[comparison.verdict]}
                  </span>
                ) : null}
              </div>
              {comparison ? (
                <div className="mt-3 space-y-3">
                  <FeedbackBlock value={comparison.overview} highlighted />
                  <FeedbackBlock
                    label="Strengths"
                    value={comparison.strengths.length ? comparison.strengths : "No strengths identified."}
                  />
                  <FeedbackBlock
                    label="Needs work"
                    value={comparison.weaknesses.length ? comparison.weaknesses : "No weaknesses identified."}
                  />
                  <FeedbackBlock label="Audience reaction" value={comparison.audience_reaction} />
                  <FeedbackBlock label="What to improve" value={comparison.improvements} />
                  <FeedbackBlock label="Next test" value={comparison.next_test} />
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted">
                  {analysis.summary_status !== "ready"
                    ? "This comparison will appear after the summary is ready."
                    : analysis.comparison_feedback_status === "pending"
                      ? "Your comparison is being prepared."
                      : "There isn’t enough shared metric data to show a comparison yet."}
                </p>
              )}
            </Card>
          ) : null}

          {analysis ? (
            <Card>
              <h2 className="text-xl font-black">Audience comments</h2>
              <p className="mt-4 text-sm leading-5 text-muted">
                {analysis.audience_comments.description ??
                  analysis.audience_comments.message ??
                  "Audience comments are not available yet."}
              </p>
              {analysis.audience_comments.state === "consent_required" ? (
                <button
                  type="button"
                  onClick={() => setConsentDialogOpen(true)}
                  className="mt-4 min-h-10 rounded-xl bg-primary px-4 text-sm font-black text-white hover:bg-primary-hover"
                >
                  Review AI data use
                </button>
              ) : null}
              {analysis.audience_comments.items?.length ? (
                <>
                  <button
                    type="button"
                    aria-expanded={showComments}
                    onClick={() => setShowComments((current) => !current)}
                    className="mt-4 min-h-10 text-sm font-black text-primary-hover"
                  >
                    {showComments ? "Hide comments" : `Show comments (${analysis.audience_comments.items.length})`}
                  </button>
                  {showComments ? (
                    <ul className="mt-2 divide-y divide-line border-t border-line">
                      {analysis.audience_comments.items.map((comment) => (
                        <li key={`${comment.timestamp}-${comment.text}`} className="py-3">
                          <p className="whitespace-pre-wrap text-sm leading-5 text-ink">{comment.text}</p>
                          <p className="mt-1 text-xs text-muted">
                            {shortDate(comment.timestamp)} · {comment.like_count}{" "}
                            {comment.like_count === 1 ? "like" : "likes"}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </Card>
          ) : null}
        </div>
      )}
      <AiConsentDialog
        open={consentDialogOpen}
        busy={savingConsent}
        onAccept={acceptConsent}
        onNotNow={() => setConsentDialogOpen(false)}
      />
    </section>
  );
}
