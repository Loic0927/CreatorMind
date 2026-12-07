import type { InstagramComparisonFeedback, PostAnalysisView } from "../../../shared/api";

export const verdictLabels: Record<InstagramComparisonFeedback["verdict"], string> = {
  above_usual: "Above usual",
  below_usual: "Below usual",
  within_usual: "Within usual",
  mixed: "Mixed",
};

export function comparisonUnavailableMessage(analysis?: PostAnalysisView) {
  const required = analysis?.required_comparable_posts ?? 6;
  const count = Math.max(0, Math.min(analysis?.comparable_count ?? 0, required));
  const formats = { Reel: "Reels", Image: "Images", Carousel: "Carousels" };
  const format = formats[analysis?.media_format as keyof typeof formats] ?? "posts";
  if (analysis?.not_comparable_reason === "too_few_posts") {
    return `Comparison unlocks once you have at least ${required} other analyzed ${format} to compare against. You have ${count} so far — track ${required - count} more.`;
  }
  if (analysis?.not_comparable_reason === "too_early") {
    return `This post is ${analysis.age_days} days old, so it's compared with other ${format} at the same age. Comparison needs at least ${required} of them with data from that age — ${count} of ${required} available so far. Check back as more data comes in.`;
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

export function feedbackPollDelay(analysis?: PostAnalysisView) {
  if (analysis?.summary_status === "waiting_24h") {
    return Math.max(30_000, Date.parse(analysis.summary_available_at) - Date.now());
  }
  if (analysis?.summary_status === "pending" || analysis?.comparison_feedback_status === "pending") {
    return 5_000;
  }
  return null;
}

export function scheduleFeedbackRefresh<T>(
  delay: number,
  load: () => Promise<T>,
  update: (value: T) => void,
  nextDelay: (value: T) => number | null,
) {
  const maxAttempts = 18;
  let attempts = 0;
  let active = true;
  const poll = () => {
    attempts += 1;
    void load().then(
      (value) => {
        if (!active) return;
        update(value);
        const interval = nextDelay(value);
        if (interval !== null && attempts < maxAttempts) timer = setTimeout(poll, interval);
      },
      () => {
        if (active && attempts < maxAttempts) timer = setTimeout(poll, 30_000);
      },
    );
  };
  let timer = setTimeout(poll, delay);
  return () => {
    active = false;
    clearTimeout(timer);
  };
}
