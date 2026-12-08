import { useEffect, useMemo, useRef, useState } from "react";
import type {
  InstagramComparisonFeedback,
  PostAnalysisView,
  TikTokTrackedPost,
  TrackedPost,
} from "../../../shared/api";

export const verdictLabels: Record<InstagramComparisonFeedback["verdict"], string> = {
  above_usual: "Above usual",
  below_usual: "Below usual",
  within_usual: "Within usual",
  mixed: "Mixed",
};

export function comparisonUnavailableMessage(analysis?: PostAnalysisView) {
  const required = analysis?.required_comparable_posts ?? 6;
  const count = analysis?.comparable_count ?? 0;
  const formats = { Reel: "Reels", Image: "Images", Carousel: "Carousels" };
  const format = formats[analysis?.media_format as keyof typeof formats] ?? "posts";
  if (analysis?.not_comparable_reason === "too_few_posts") {
    return `Comparison unlocks once you have at least ${required} other analyzed ${format} to compare against. You have ${count} so far — track ${required - count} more.`;
  }
  if (analysis?.not_comparable_reason === "too_early") {
    const available = Math.max(0, Math.min(count, required));
    return `This post is ${analysis.age_days} days old, so it's compared with other ${format} at the same age. Comparison needs at least ${required} of them with data from that age — ${available} of ${required} available so far. Check back as more data comes in.`;
  }
  return `Comparison needs at least ${required} other analyzed posts in the same format.`;
}

export function summaryWaitingMessage(availableAt: string) {
  const localTime = new Date(availableAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `Your summary will be ready 24 hours after this post was published (around ${localTime}).`;
}

export function useAnalysisReport<T extends AnalyzedPost>(
  id: string | undefined,
  load: (id: string) => Promise<T>,
  refreshPost: (id: string) => Promise<T>,
  onFailure?: (reason: unknown) => void,
) {
  const selection = useMemo(() => ({ id, load, refreshPost }), [id, load, refreshPost]);
  type Request = { selection: typeof selection; refresh: boolean };
  type Attempt = { selection: typeof selection; request: Request | undefined };
  type Result = Attempt &
    (
      { status: "loading" } | { status: "ready"; post: T; cooldownUntil: number } | { status: "error"; reason: unknown }
    );
  const [request, setRequest] = useState<Request>();
  const [result, setResult] = useState<Result>();
  const [expiredCooldown, setExpiredCooldown] = useState(0);
  const comparisonRefresh = useRef<(Attempt & { response: Promise<T> }) | null>(null);
  const activeRequest = request?.selection === selection ? request : undefined;
  const current = result?.selection === selection && result.request === activeRequest ? result : undefined;
  const cooldownUntil = current?.status === "ready" ? current.cooldownUntil : 0;
  const cooldown = cooldownUntil > expiredCooldown;

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setExpiredCooldown(cooldownUntil), cooldownUntil - Date.now());
    return () => clearTimeout(timer);
  }, [cooldown, cooldownUntil]);

  useEffect(() => {
    const { id, load, refreshPost } = selection;
    if (!id) return;
    const scope = { selection, request: activeRequest };
    let cooldownUntil = 0;
    return scheduleFeedbackRefresh({
      request: async () => {
        if (!activeRequest?.refresh) return load(id);
        const post = await refreshPost(id);
        cooldownUntil = Date.now() + 60_000;
        return post;
      },
      poll: () => load(id),
      refreshPendingComparison: activeRequest?.refresh
        ? undefined
        : () => {
            const previous = comparisonRefresh.current;
            if (previous?.selection === selection && previous.request === activeRequest) return previous.response;
            const response = refreshPost(id);
            comparisonRefresh.current = { ...scope, response };
            return response;
          },
      onPending: () => setResult({ ...scope, status: "loading" }),
      onReady: (post) =>
        setResult({ ...scope, status: "ready", post, cooldownUntil: cooldownUntil > Date.now() ? cooldownUntil : 0 }),
      onError: (reason) => {
        setResult({ ...scope, status: "error", reason });
        onFailure?.(reason);
      },
    });
  }, [activeRequest, onFailure, selection]);

  return {
    post: current?.status === "ready" ? current.post : null,
    error: current?.status === "error" ? current : null,
    cooldown,
    refresh: () => {
      if (current && current.status !== "loading" && !cooldown) setRequest({ selection, refresh: true });
    },
    retry: () => {
      if (current?.status === "error") setRequest({ selection, refresh: activeRequest?.refresh ?? false });
    },
  };
}

type AnalyzedPost = TrackedPost | TikTokTrackedPost;

const pollInterval = 5_000;
const analysisTimeout = 5 * 60_000;

function scheduleFeedbackRefresh<T extends AnalyzedPost>({
  request,
  poll,
  refreshPendingComparison,
  onPending,
  onReady,
  onError,
}: {
  request: () => Promise<T>;
  poll: () => Promise<T>;
  refreshPendingComparison?: () => Promise<T>;
  onPending: () => void;
  onReady: (post: T) => void;
  onError: (reason: unknown) => void;
}) {
  let active = true;
  let nextPoll: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    active = false;
    clearTimeout(nextPoll);
    clearTimeout(deadline);
  }

  function fail(reason: unknown) {
    if (!active) return;
    stop();
    onError(reason);
  }

  function startDeadline() {
    deadline = setTimeout(() => fail(new Error("Analysis timed out after 5 minutes.")), analysisTimeout);
  }

  function check(load: () => Promise<T>, refreshComparison?: () => Promise<T>) {
    void Promise.resolve()
      .then(() => (active ? load() : undefined))
      .then((post) => {
        const analysis = post?.analysis;
        if (
          active &&
          refreshComparison &&
          analysis?.summary_status === "ready" &&
          "comparison_feedback_status" in analysis &&
          analysis.comparison_feedback_status === "pending"
        ) {
          return refreshComparison();
        }
        return post;
      })
      .then((post) => {
        if (!active || !post) return;
        const analysis = post.analysis;
        if (
          !analysis ||
          analysis.summary_status === "pending" ||
          ("comparison_feedback_status" in analysis && analysis.comparison_feedback_status === "pending")
        ) {
          onPending();
          nextPoll = setTimeout(() => check(poll), pollInterval);
          return;
        }

        clearTimeout(deadline);
        onReady(post);
        if (analysis.summary_status === "waiting_24h") {
          const delay = Math.max(30_000, Date.parse(analysis.summary_available_at) - Date.now());
          nextPoll = setTimeout(() => {
            startDeadline();
            check(poll);
          }, delay);
        }
      })
      .catch(fail);
  }

  startDeadline();
  check(request, refreshPendingComparison);
  return stop;
}

export function truncateQuotedAnchors(statement: string) {
  const limit = 80;
  return statement.replace(
    /“([^”]+)”|"([^"]+)"|‘([^’]+(?:’\p{L}[^’]*)*)’|(^|[\s(])'([^']+(?:'\p{L}[^']*)*)'(?!\p{L})/gu,
    (match, curlyDouble, straightDouble, curlySingle, beforeSingle = "", straightSingle) => {
      const phrase = curlyDouble ?? straightDouble ?? curlySingle ?? straightSingle ?? "";
      const characters = Array.from(phrase);
      if (characters.length <= limit) return match;

      const prefix = characters.slice(0, limit).join("");
      const wordEnd = prefix.search(/\s+\S*$/u);
      const excerpt = wordEnd >= limit / 2 ? prefix.slice(0, wordEnd) : prefix;
      return `${beforeSingle}${match[beforeSingle.length]}${excerpt.trimEnd()}…${match.at(-1)}`;
    },
  );
}
