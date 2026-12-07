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
import { errorMessage, formatNumber, formatRate, metricLabel } from "@/lib/format";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { DashboardPlatform, PlatformNavigator } from "@/components/dashboard/PlatformNavigator";
import { Card, ErrorBanner, Metric, PageTitle } from "@/components/dashboard/ui";
import { FindingsGrid, Headline, UsualRangeCard } from "@/components/dashboard/AnalysisParts";
import type { CitedStatement } from "../../../../shared/api";
import {
  comparisonUnavailableMessage,
  feedbackPollDelay,
  scheduleFeedbackRefresh,
  summaryWaitingMessage,
  verdictLabels,
} from "@/lib/instagram-report";

const deletedMediaCodes = ["media_not_found", "instagram_media_unavailable"];
const staleMessage = "Couldn't update, showing earlier data";
const backButton = "min-h-10 rounded-xl bg-selected px-4 text-sm font-bold text-selected-ink hover:bg-line-strong";
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const cover = (post: TrackedPost) => post.media.thumbnail_url || post.media.media_url;
function FeedbackBlock({
  label,
  value,
  highlighted = false,
}: {
  label?: string;
  value: string | CitedStatement[];
  highlighted?: boolean;
}) {
  return (
    <div className={`rounded-xl p-4 ${highlighted ? "bg-selected" : "bg-subtle"}`}>
      {label ? <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">{label}</p> : null}
      {typeof value === "string" ? (
        <p className={`text-sm text-ink ${label ? "mt-2" : ""}`}>{value}</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
          {value.map(({ fact_id, statement }) => (
            <li key={`${fact_id}-${statement}`}>{statement}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
  const [selectedId, setSelectedId] = useState(initialId ?? "");
  const [post, setPost] = useState<TrackedPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (id: string) => {
      setLoading(true);
      setError("");
      try {
        setPost(await getTrackedPost(session, id));
      } catch (reason) {
        setError(errorMessage(reason, "Couldn't load this post."));
      } finally {
        setLoading(false);
      }
    },
    [session],
  );

  const loadPosts = useCallback(
    () =>
      Promise.all([getTrackedPosts(session), getTikTokTrackedPosts(session).catch(() => ({ items: [] }))])
        .then(([instagram, tikTok]) => {
          setPosts(instagram.items);
          setTikTokPosts(
            [...tikTok.items].sort(
              (left, right) =>
                new Date(right.published_at ?? right.created_at).getTime() -
                new Date(left.published_at ?? left.created_at).getTime(),
            ),
          );
        })
        .catch((reason) => setError(errorMessage(reason, "Couldn't load posts.")))
        .finally(() => setLoading(false)),
    [session],
  );

  useEffect(() => {
    setSelectedId(initialId ?? "");
    if (initialId) void load(initialId);
    else void loadPosts();
  }, [initialId, load, loadPosts]);

  const choose = (id: string) => {
    setDeleted(false);
    setShowComments(false);
    setSelectedId(id);
    onOpen?.(id);
    void load(id);
  };

  const back = () => {
    setSelectedId("");
    setPost(null);
    onClear();
    setLoading(true);
    void loadPosts();
  };

  const changePlatform = (nextPlatform: DashboardPlatform) => {
    setPlatform(nextPlatform);
    onPlatformChange?.(nextPlatform);
    setDeleted(false);
    setShowComments(false);
  };

  const refreshMetrics = async () => {
    if (!selectedId || refreshing || cooldown) return;
    setRefreshing(true);
    setError("");
    try {
      setPost(await refreshTrackedPost(session, selectedId));
      setCooldown(true);
      window.setTimeout(() => setCooldown(false), 60_000);
    } catch (reason) {
      if (reason instanceof ApiError && deletedMediaCodes.includes(reason.code)) setDeleted(true);
      else if (reason instanceof ApiError && reason.code === "consent_required") setConsentDialogOpen(true);
      else setError(errorMessage(reason, staleMessage));
    } finally {
      setRefreshing(false);
    }
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    setError("");
    try {
      await grantAIProcessingConsent(session);
      setConsentDialogOpen(false);
      await refreshMetrics();
    } catch (reason) {
      setError(errorMessage(reason, "Could not save AI processing consent."));
    } finally {
      setSavingConsent(false);
    }
  };

  const analysis = post?.analysis;
  const summary = analysis?.summary_sections;
  const comparison = analysis?.summary_status === "ready" ? analysis.comparison_feedback : null;
  useEffect(() => {
    const delay = feedbackPollDelay(analysis);
    if (!selectedId || delay === null || refreshing || deleted) return;
    return scheduleFeedbackRefresh(delay, () => getTrackedPost(session, selectedId), setPost);
  }, [analysis, deleted, refreshing, selectedId, session]);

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
      {error ? (
        <p className="mb-3 text-sm text-muted">
          {error.includes("reconnect") ? "Reconnect Instagram to update." : staleMessage}
        </p>
      ) : null}
      {deleted ? (
        <Card>
          <p className="text-lg font-black">This post is deleted</p>
          <p className="mt-2 text-sm text-muted">This post is no longer available on Instagram.</p>
          <button onClick={back} className={`mt-5 ${backButton}`}>
            Back
          </button>
        </Card>
      ) : loading || !post ? (
        <LoadingState label="Analyzing your post" />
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
                  onClick={() => void refreshMetrics()}
                  disabled={refreshing || cooldown}
                  className="-ml-3 mt-auto flex min-h-11 w-fit items-end px-3 pb-0 text-[13px] font-semibold text-primary disabled:opacity-50"
                >
                  {refreshing ? "Refreshing…" : cooldown ? "Refreshed" : "Refresh metrics"}
                </button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              <Headline label="Reach" value={formatNumber(post.latest?.reach)} />
              <Headline label="Views" value={formatNumber(post.latest?.views)} />
              <Headline label="Engagement" value={formatRate(post.latest?.engagement_rate)} />
            </div>
          </Card>

          {analysis &&
          (summary || analysis.summary_status === "waiting_24h" || analysis.summary_status === "pending") ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              {summary ? (
                <div className="mt-3 space-y-3">
                  <FeedbackBlock value={summary.headline} highlighted />
                  <FeedbackBlock label="Content" value={summary.content} />
                  <FeedbackBlock label="Performance" value={summary.performance} />
                  <FeedbackBlock label="Caption & hashtags" value={summary.caption_hashtags} />
                  {summary.audience_fit ? <FeedbackBlock label="Audience fit" value={summary.audience_fit} /> : null}
                  <FeedbackBlock label="Comments" value={summary.comments} />
                </div>
              ) : (
                <p className="mt-3 text-[15px] leading-5 text-muted">
                  {analysis.summary_status === "waiting_24h"
                    ? summaryWaitingMessage(analysis.summary_available_at)
                    : "Your summary is being prepared."}
                </p>
              )}
            </Card>
          ) : null}

          {analysis?.comparable ? (
            <>
              <FindingsGrid standsOut={analysis.stands_out} weaker={analysis.weaker} />
              <UsualRangeCard rows={analysis.usual_ranges} />
            </>
          ) : (
            <Card>
              <p className="text-sm text-muted">{comparisonUnavailableMessage(analysis)}</p>
            </Card>
          )}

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
                  {analysis.summary_status === "ready"
                    ? "Your comparison is being prepared."
                    : "This comparison will appear after the summary is ready."}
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
