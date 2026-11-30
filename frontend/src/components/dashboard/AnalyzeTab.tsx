"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  NotComparableReason,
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
import { FindingCard, Headline, RangeBar } from "@/components/dashboard/AnalysisParts";
import { parseSummary } from "@/lib/summary";

const deletedMediaCodes = ["media_not_found", "instagram_media_unavailable"];
const staleMessage = "Couldn't update, showing earlier data";
const backButton = "min-h-10 rounded-xl bg-selected px-4 text-sm font-bold text-selected-ink hover:bg-line-strong";
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const cover = (post: TrackedPost) => post.media.thumbnail_url || post.media.media_url;
const comparisonUnavailableMessage = (reason?: NotComparableReason | null) => {
  if (reason === "too_early") return "Too early to compare — check back later.";
  if (reason === "too_few_posts") return "Track more posts in this format to compare.";
  return "Not enough comparable posts yet.";
};

export function AnalyzeTab({
  session,
  initialId,
  onOpen,
  onClear,
  detailTitle = "Analyze",
}: {
  session: Session;
  initialId?: string;
  onOpen?: (id: string) => void;
  onClear: () => void;
  detailTitle?: string;
}) {
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [tikTokPosts, setTikTokPosts] = useState<TikTokTrackedPost[]>([]);
  const [platform, setPlatform] = useState<DashboardPlatform>("Instagram");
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

  const analysis = post?.analysis;
  const summarySections = analysis?.summary ? parseSummary(analysis.summary) : null;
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

          {analysis?.summary ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              {summarySections ? (
                <div className="mt-3 space-y-3">
                  <div className="rounded-xl bg-selected p-4">
                    <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Diagnosis</p>
                    <p className="mt-2 text-sm text-ink">{summarySections.diagnosis}</p>
                  </div>
                  <div className="rounded-xl bg-subtle p-4">
                    <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Evidence</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
                      {summarySections.evidence.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-subtle p-4">
                      <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Hypothesis</p>
                      <p className="mt-2 text-sm text-ink">{summarySections.hypothesis}</p>
                    </div>
                    <div className="rounded-xl bg-subtle p-4">
                      <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Experiment</p>
                      <p className="mt-2 text-sm text-ink">{summarySections.experiment}</p>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-subtle p-4">
                      <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Measure</p>
                      <p className="mt-2 text-sm text-ink">{summarySections.measure}</p>
                    </div>
                    <div className="rounded-xl bg-subtle p-4">
                      <p className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Do not change</p>
                      <p className="mt-2 text-sm text-ink">{summarySections.doNotChange}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-[15px] leading-5 text-ink">{analysis.summary}</p>
              )}
            </Card>
          ) : analysis?.summary_status === "pending" ? (
            <Card>
              <h2 className="text-xl font-black">Summary</h2>
              <p className="mt-3 text-[15px] leading-5 text-muted">Your summary is being prepared.</p>
            </Card>
          ) : null}

          {analysis?.comparable ? (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <FindingCard
                  title="Stands out"
                  positive
                  rows={analysis.stands_out}
                  empty="Nothing is above the usual range."
                />
                <FindingCard title="Weaker" rows={analysis.weaker} empty="Nothing is weaker than usual." />
              </div>
              <Card>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-xl font-black">Usual range</h2>
                  <span aria-hidden className="text-lg">
                    ⌃
                  </span>
                </div>
                <div className="space-y-5">
                  {analysis.usual_ranges.map((row) => (
                    <RangeBar key={row.metric} row={row} />
                  ))}
                </div>
              </Card>
            </>
          ) : (
            <Card>
              <p className="text-sm text-muted">{comparisonUnavailableMessage(analysis?.not_comparable_reason)}</p>
            </Card>
          )}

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
