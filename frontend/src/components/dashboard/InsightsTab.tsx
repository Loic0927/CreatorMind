"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  AccountInsights,
  InsightFields,
  InsightPost,
  PerformancePost,
  Session,
  TikTokTrackedList,
} from "@/lib/postbridge";
import {
  ApiError,
  getAccountInsights,
  getTikTokTrackedPosts,
  grantAIProcessingConsent,
  refreshTrackedPost,
  refreshTikTokTrackedPost,
} from "@/lib/postbridge";
import { AiConsentDialog } from "@/components/dashboard/AiConsentDialog";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { DashboardPlatform, PlatformNavigator } from "@/components/dashboard/PlatformNavigator";
import { Card } from "@/components/dashboard/ui";
import { UnifiedSelect } from "@/components/ui/UnifiedSelect";
import { errorMessage, formatMetric, formatNumber } from "@/lib/format";

type MetricColumn = "views" | "reach" | "likes" | "engagement_rate" | "shares" | "saves" | "comments";
type SortKey = MetricColumn | "rank" | "newest";
type Post = {
  id: string;
  thumbnail_url?: string | null;
  published_at: string;
  rank?: number | null;
  metrics: Partial<Record<MetricColumn, number | null | undefined>>;
  refresh?: { label: string; disabled: boolean; run: () => void };
};
type Highlight = {
  label: string;
  tracked_post_id: string;
  thumbnail_url?: string | null;
  published_at: string;
  metric: MetricColumn;
  value: number | null | undefined;
};

const instagramMetrics: MetricColumn[] = ["views", "reach", "engagement_rate", "shares", "saves", "comments"];
const tiktokMetrics: MetricColumn[] = ["views", "likes", "engagement_rate", "shares", "comments"];
const sortLabels: Record<SortKey, string> = {
  rank: "Rank",
  newest: "Newest",
  views: "Views",
  reach: "Reach",
  likes: "Likes",
  engagement_rate: "Engagement",
  shares: "Shares",
  saves: "Saves",
  comments: "Comments",
};
const highlightChips: Record<string, string> = {
  "Highest reach": "Top reach",
  "Lowest reach": "Lowest reach",
  "Highest views": "Top views",
  "Lowest views": "Lowest views",
  "Highest engagement": "Top engagement",
  "Lowest engagement": "Lowest engagement",
};
const collapsedCount = 5;
const staleMessage = "Couldn't update, showing earlier data";
const reconnectMessage = "Reconnect Instagram to update.";
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dateWithYearFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function InsightsTab({ session, onOpen }: { session: Session; onOpen: (trackedId: string) => void }) {
  const [platform, setPlatform] = useState<DashboardPlatform>("Instagram");
  return (
    <section className="mx-auto w-full max-w-[880px]">
      <PlatformNavigator value={platform} onChange={setPlatform} className="mb-5 md:mb-7" />
      {platform === "Instagram" ? (
        <InstagramInsights session={session} onOpen={onOpen} />
      ) : (
        <TikTokInsights session={session} onOpen={(id) => onOpen(`tiktok:${id}`)} />
      )}
    </section>
  );
}

function useInsightPolling(status: InsightFields["insight_status"], load: () => Promise<void>) {
  useEffect(() => {
    if (status !== "pending") return;
    const timer = window.setInterval(() => void load(), 4000);
    const stop = window.setTimeout(() => window.clearInterval(timer), 60000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [status, load]);
}

function InstagramInsights({ session, onOpen }: { session: Session; onOpen: (id: string) => void }) {
  const [data, setData] = useState<AccountInsights | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [cooldowns, setCooldowns] = useState<Set<string>>(new Set());
  const [consentOpen, setConsentOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await getAccountInsights(session));
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "consent_required") {
        setConsentOpen(true);
        setError("");
        return;
      }
      setError(errorMessage(reason, "Couldn't load insights."));
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);
  useInsightPolling(data?.insight_status, load);

  const refresh = async (post: PerformancePost) => {
    const id = post.tracked_post_id;
    if (!post.needs_refresh || refreshing || cooldowns.has(id)) return;
    setRefreshing(id);
    setError("");
    try {
      await refreshTrackedPost(session, id);
      setCooldowns((current) => new Set(current).add(id));
      window.setTimeout(() => {
        setCooldowns((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }, 60_000);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, "").toLowerCase().includes("reconnect") ? reconnectMessage : staleMessage);
    } finally {
      setRefreshing(null);
    }
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    setError("");
    try {
      await grantAIProcessingConsent(session);
      setConsentOpen(false);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, "Could not save AI processing consent."));
    } finally {
      setSavingConsent(false);
    }
  };

  const notice =
    error ||
    (data?.sync_status === "failed"
      ? staleMessage
      : data?.sync_status === "reconnect_required"
        ? reconnectMessage
        : "");
  const posts = data?.performance_posts.map((post): Post => {
    const id = post.tracked_post_id;
    return {
      ...post,
      id,
      refresh: post.needs_refresh
        ? {
            label: refreshing === id ? "Refreshing…" : cooldowns.has(id) ? "Refreshed" : "Refresh",
            disabled: refreshing !== null || cooldowns.has(id),
            run: () => void refresh(post),
          }
        : undefined,
    };
  });

  return (
    <>
      {notice && <p className="mb-3 text-sm text-muted">{notice}</p>}
      {data && posts ? (
        <InsightsContent
          data={data}
          highlights={data.highlights}
          posts={posts}
          metrics={instagramMetrics}
          rankBasis="Rank by views among mature posts of the same format"
          onOpen={onOpen}
          onConsent={() => setConsentOpen(true)}
        />
      ) : (
        <LoadingState label="Preparing your insights" />
      )}
      <AiConsentDialog
        open={consentOpen}
        busy={savingConsent}
        onAccept={acceptConsent}
        onNotNow={() => setConsentOpen(false)}
      />
    </>
  );
}

function TikTokInsights({ session, onOpen }: { session: Session; onOpen: (id: string) => void }) {
  const [data, setData] = useState<TikTokTrackedList | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await getTikTokTrackedPosts(session));
      setError("");
    } catch (reason) {
      setError(errorMessage(reason, "Couldn't load TikTok insights."));
      setData((current) => current ?? { items: [] });
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);
  useInsightPolling(data?.insight_status, load);

  const refresh = async (id: string) => {
    if (refreshing) return;
    setRefreshing(id);
    try {
      await refreshTikTokTrackedPost(session, id);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, "Couldn't refresh TikTok metrics."));
    } finally {
      setRefreshing(null);
    }
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    try {
      await grantAIProcessingConsent(session);
      setConsentOpen(false);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, "Could not save AI processing consent."));
    } finally {
      setSavingConsent(false);
    }
  };

  const posts = data?.items.map((post): Post => ({
    ...post,
    published_at: post.published_at ?? post.created_at,
    metrics: {
      views: post.views,
      likes: post.likes,
      engagement_rate: post.engagement_rate,
      shares: post.shares,
      comments: post.comments,
    },
    refresh: {
      label: refreshing === post.id ? "Refreshing…" : "Refresh",
      disabled: refreshing !== null,
      run: () => void refresh(post.id),
    },
  }));

  return (
    <>
      {error && <p className="mb-3 text-sm text-muted">{error}</p>}
      {data && posts ? (
        <InsightsContent
          data={data}
          highlights={tiktokHighlights(posts)}
          posts={posts}
          metrics={tiktokMetrics}
          rankBasis="Rank by views among mature videos"
          onOpen={onOpen}
          onConsent={() => setConsentOpen(true)}
        />
      ) : (
        <LoadingState label="Preparing your TikTok insights" />
      )}
      <AiConsentDialog
        open={consentOpen}
        busy={savingConsent}
        onAccept={acceptConsent}
        onNotNow={() => setConsentOpen(false)}
      />
    </>
  );
}

function tiktokHighlights(posts: Post[]): Highlight[] {
  const extremes = (metric: MetricColumn, label: string): Highlight[] => {
    const eligible = posts.flatMap((post) => {
      const value = post.metrics[metric];
      return value == null ? [] : [{ post, value }];
    });
    if (!eligible.length) return [];
    const highest = eligible.reduce((a, b) => (a.value >= b.value ? a : b));
    const lowest = eligible.reduce((a, b) => (a.value <= b.value ? a : b));
    return [highest, lowest].map(({ post, value }, index) => ({
      label: `${index === 0 ? "Highest" : "Lowest"} ${label}`,
      tracked_post_id: post.id,
      thumbnail_url: post.thumbnail_url,
      published_at: post.published_at,
      metric,
      value,
    }));
  };
  const highlights = [...extremes("views", "views"), ...extremes("engagement_rate", "engagement")];
  return highlights.length === 4 ? highlights : [];
}

function InsightsContent({
  data,
  highlights,
  posts,
  metrics,
  rankBasis,
  onOpen,
  onConsent,
}: {
  data: InsightFields;
  highlights: Highlight[];
  posts: Post[];
  metrics: MetricColumn[];
  rankBasis: string;
  onOpen: (id: string) => void;
  onConsent: () => void;
}) {
  const years = new Set(posts.map((post) => new Date(post.published_at).getUTCFullYear()).filter(Number.isFinite));
  const formatDate = (value: string | null) => {
    const date = new Date(value ?? NaN);
    if (Number.isNaN(date.getTime())) return "–";
    return (years.size > 1 ? dateWithYearFormat : dateFormat).format(date);
  };
  return (
    <div className="space-y-7">
      {highlights.length > 0 && (
        <section
          aria-label="Performance summary"
          className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-selected/40 sm:grid-cols-4"
        >
          {highlights.map((item, index) => (
            <button
              type="button"
              key={item.label}
              onClick={() => onOpen(item.tracked_post_id)}
              className={`flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 border-line p-3 text-left hover:bg-selected focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary ${index % 2 ? "border-l" : ""} ${index ? "sm:border-l" : ""} ${index >= 2 ? "border-t sm:border-t-0" : ""}`}
            >
              <span className="w-full text-[11px] font-bold uppercase tracking-wide text-muted">{item.label}</span>
              <PostThumbnail url={item.thumbnail_url} className="h-9 w-8 rounded-md object-cover" />
              <span className="min-w-0">
                <span className="block break-words text-lg font-black leading-tight tabular-nums">
                  {formatMetric(item.metric, item.value)}
                </span>
                <time dateTime={item.published_at} className="block text-xs text-muted">
                  {formatDate(item.published_at)}
                </time>
              </span>
            </button>
          ))}
        </section>
      )}
      <InsightSection data={data} onOpen={onOpen} onConsent={onConsent} formatDate={formatDate} />
      <PostsTable
        posts={posts}
        highlights={highlights}
        metrics={metrics}
        rankBasis={rankBasis}
        onOpen={onOpen}
        formatDate={formatDate}
      />
    </div>
  );
}

function PostThumbnail({ url, className }: { url?: string | null; className: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={`shrink-0 ${className}`} />
  ) : (
    <span aria-hidden="true" className={`block shrink-0 bg-line-strong ${className}`} />
  );
}

function InsightSection({
  data,
  onOpen,
  onConsent,
  formatDate,
}: {
  data: InsightFields;
  onOpen: (id: string) => void;
  onConsent: () => void;
  formatDate: (value: string | null) => string;
}) {
  const { insight, insight_status: status } = data;
  if (!insight && status !== "pending" && status !== "consent_required") return null;

  const thumbnail = (post: InsightPost, label: string) => (
    <button
      type="button"
      key={post.tracked_post_id}
      onClick={() => onOpen(post.tracked_post_id)}
      aria-label={`${label}, ${formatDate(post.published_at)}`}
      className="text-left text-xs text-muted hover:text-primary-hover"
    >
      <PostThumbnail url={post.thumbnail_url} className="h-[72px] w-[72px] rounded-lg object-cover" />
      <time dateTime={post.published_at ?? undefined} className="mt-1 block">
        {formatDate(post.published_at)}
      </time>
    </button>
  );
  return (
    <section aria-labelledby="insight-title">
      <h2 id="insight-title" className="text-xl font-black">
        Insight
      </h2>
      {insight ? (
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          <div className="border-t-2 border-sky px-2 py-3">
            <h3 className="text-base font-black">What worked</h3>
            <p className="mt-2 text-xs font-bold">Outstanding post</p>
            {insight.selection_basis && (
              <p className="mt-0.5 text-xs leading-snug text-muted">{insight.selection_basis}</p>
            )}
            <div className="mt-2">{thumbnail(insight.best_post, "Open outstanding post")}</div>
            <InsightBullets entries={insight.strengths} />
          </div>
          <div className="border-t-2 border-line-strong px-2 py-3">
            <h3 className="text-base font-black">Needs improvement</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {insight.weakest_posts.map((post, index) => thumbnail(post, `Open weaker post ${index + 1}`))}
            </div>
            <InsightBullets entries={insight.weaknesses} />
          </div>
          <div className="border-t-2 border-primary bg-selected px-3 py-3">
            <h3 className="text-base font-black text-selected-ink">Next post recipe</h3>
            <InsightBullets entries={insight.next_post_plan} />
          </div>
        </div>
      ) : status === "pending" ? (
        <p className="mt-2 text-sm text-muted" role="status">
          Your insight is being prepared.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">AI processing consent is required for insights.</p>
          <button
            type="button"
            onClick={onConsent}
            className="mt-3 min-h-10 rounded-xl bg-primary px-4 text-sm font-black text-surface hover:bg-primary-hover"
          >
            Review AI data use
          </button>
        </>
      )}
    </section>
  );
}

function InsightBullets({ entries }: { entries: string[] }) {
  return (
    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-snug">
      {entries.slice(0, 2).map((entry, index) => (
        <li key={index}>
          {entry.split(/(\d+(?:,\d{3})*(?:\.\d+)?%?)/g).map((part, partIndex) =>
            partIndex % 2 ? (
              <strong key={partIndex} className="font-extrabold">
                {part}
              </strong>
            ) : (
              part
            ),
          )}
        </li>
      ))}
    </ul>
  );
}

function PostsTable({
  posts,
  highlights,
  metrics,
  rankBasis,
  onOpen,
  formatDate,
}: {
  posts: Post[];
  highlights: Highlight[];
  metrics: MetricColumn[];
  rankBasis: string;
  onOpen: (id: string) => void;
  formatDate: (value: string) => string;
}) {
  const [sorting, setSorting] = useState<{ key: SortKey; direction: "ascending" | "descending" }>({
    key: "newest",
    direction: "descending",
  });
  const [showAll, setShowAll] = useState(false);
  const sortBy = (key: SortKey, toggle = false) => {
    setSorting((current) => ({
      key,
      direction:
        toggle && current.key === key
          ? current.direction === "ascending"
            ? "descending"
            : "ascending"
          : key === "rank"
            ? "ascending"
            : "descending",
    }));
  };
  const sortValue = (post: Post) => {
    if (sorting.key === "rank") return post.rank;
    if (sorting.key === "newest") {
      const timestamp = Date.parse(post.published_at);
      return Number.isNaN(timestamp) ? null : timestamp;
    }
    return post.metrics[sorting.key];
  };
  const sorted = [...posts].sort((a, b) => {
    const left = sortValue(a);
    const right = sortValue(b);
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return sorting.direction === "ascending" ? left - right : right - left;
  });
  const visible = showAll ? sorted : sorted.slice(0, collapsedCount);
  const rankStyle = sorting.key === "rank" ? "text-ink" : "text-muted";

  const sortHeader = (key: SortKey, label: string, className = "", title?: string) => {
    const active = sorting.key === key;
    return (
      <th key={key} scope="col" aria-sort={active ? sorting.direction : undefined} className={className}>
        <button
          type="button"
          title={title}
          onClick={() => sortBy(key, true)}
          className={`inline-flex min-h-10 items-center gap-1 whitespace-nowrap hover:text-primary-hover ${active ? "font-bold text-primary-hover" : "font-medium"}`}
        >
          <span>{label}</span>
          <span aria-hidden="true">{active ? (sorting.direction === "ascending" ? "↑" : "↓") : "↕"}</span>
        </button>
        {key === "rank" && <span className="-mt-1 block pb-2 text-[10px] font-normal">by views</span>}
      </th>
    );
  };

  return (
    <Card>
      <div className="mb-3 flex items-center gap-3">
        <h2 id="insights-posts-title" className="text-xl font-black">
          Posts
        </h2>
        <div className="ml-auto w-[150px]">
          <UnifiedSelect
            label="Sort"
            title="Sort posts"
            options={(["newest", "rank", ...metrics] as SortKey[]).map((value) => ({
              value,
              label: sortLabels[value],
            }))}
            value={sorting.key}
            onChange={(next) => sortBy(next as SortKey)}
            compact
          />
        </div>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable posts table">
        <table
          aria-labelledby="insights-posts-title"
          className="w-full min-w-[660px] border-collapse text-left text-sm"
        >
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              {sortHeader("rank", "Rank", `pl-2 pr-3 ${rankStyle}`, rankBasis)}
              <th scope="col" className="w-[166px] px-2 font-medium">
                Post
              </th>
              {sortHeader("newest", "Date", "px-2")}
              {metrics.map((key) =>
                sortHeader(
                  key,
                  key === "engagement_rate" ? "Eng." : sortLabels[key],
                  "px-2 text-right",
                  sortLabels[key],
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((post) => {
              const date = formatDate(post.published_at);
              const chips = highlights.filter((item) => item.tracked_post_id === post.id);
              return (
                <tr key={post.id} className="cursor-pointer hover:bg-subtle" onClick={() => onOpen(post.id)}>
                  <td className={`pl-2 pr-3 tabular-nums ${rankStyle}`}>{post.rank == null ? "–" : `#${post.rank}`}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Open post from ${date}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpen(post.id);
                        }}
                        className="shrink-0 rounded-lg focus-visible:outline focus-visible:outline-primary"
                      >
                        <PostThumbnail
                          url={post.thumbnail_url}
                          className="h-[72px] w-[72px] rounded-lg object-cover sm:h-20 sm:w-20"
                        />
                      </button>
                      {chips.length > 0 && (
                        <ul aria-label="Highlights" className="flex flex-col items-start gap-1">
                          {chips.map(({ label }) => (
                            <li
                              key={label}
                              className="whitespace-nowrap rounded-full bg-selected px-1.5 py-0.5 text-[10px] font-semibold text-selected-ink"
                            >
                              {highlightChips[label]}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {post.refresh && (
                      <button
                        type="button"
                        className="mt-1 min-h-7 text-xs font-semibold text-primary-hover disabled:opacity-50"
                        disabled={post.refresh.disabled}
                        onClick={(event) => {
                          event.stopPropagation();
                          post.refresh?.run();
                        }}
                      >
                        {post.refresh.label}
                      </button>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 tabular-nums">
                    <time dateTime={post.published_at}>{date}</time>
                  </td>
                  {metrics.map((key) => (
                    <td key={key} className="whitespace-nowrap px-2 text-right tabular-nums">
                      {formatMetric(key, post.metrics[key])}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {posts.length > collapsedCount && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-11 pt-3 text-left text-sm font-black text-primary"
        >
          Show all {formatNumber(posts.length)}
        </button>
      )}
    </Card>
  );
}
