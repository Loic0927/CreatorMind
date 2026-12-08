import type { CitedStatement, InstagramComparisonFeedback, InstagramSummarySections } from "../../../../shared/api";
import { truncateQuotedAnchors, verdictLabels } from "@/lib/instagram-report";
import { Card } from "@/components/dashboard/ui";

const blockClass = "rounded-xl p-4";
const labelClass = "text-[11px] font-black uppercase tracking-[.06em] text-primary";

export function PostComparisonFeedback({
  comparison,
  message,
}: {
  comparison?: InstagramComparisonFeedback | null;
  message?: string;
}) {
  return (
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
        <p className="mt-3 text-sm text-muted">{message}</p>
      )}
    </Card>
  );
}

export function FeedbackBlock({
  label,
  value,
  highlighted = false,
  shortenQuotes = false,
}: {
  label?: string;
  value: string | CitedStatement[];
  highlighted?: boolean;
  shortenQuotes?: boolean;
}) {
  return (
    <div className={`${blockClass} ${highlighted ? "bg-selected" : "bg-subtle"}`}>
      {label ? <p className={labelClass}>{label}</p> : null}
      {typeof value === "string" ? (
        <p className={`text-sm text-ink ${label ? "mt-2" : ""}`}>{value}</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
          {value.map(({ fact_id, statement }) => (
            <li key={`${fact_id}-${statement}`}>{shortenQuotes ? truncateQuotedAnchors(statement) : statement}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const postTypeLabels = {
  share_driven: "Share-driven",
  save_driven: "Save-driven",
  conversation: "Conversation",
  like_driven: "Like-driven",
  unknown: null,
} satisfies Record<InstagramSummarySections["post_type"], string | null>;

export function PostSummarySections({ summary }: { summary: InstagramSummarySections }) {
  const postType = postTypeLabels[summary.post_type];
  return (
    <div className="mt-3 space-y-3">
      <div className={`${blockClass} flex flex-wrap items-start gap-2 bg-selected`}>
        <p className="min-w-0 flex-1 text-sm font-semibold text-ink">{summary.verdict}</p>
        {postType ? (
          <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-primary">{postType}</span>
        ) : null}
      </div>
      <div className={`${blockClass} bg-subtle`}>
        <h3 className={labelClass}>Key insights</h3>
        <ul className="mt-3 space-y-3 text-sm text-ink">
          {summary.insights.map(({ fact_id, observation, meaning }) => (
            <li key={`${fact_id}-${observation}`}>
              <p className="font-semibold">{observation}</p>
              <p className="mt-1">{meaning}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FeedbackBlock label="Worked" value={summary.worked} shortenQuotes />
        <FeedbackBlock label="Improve" value={summary.improve} shortenQuotes />
      </div>
      <FeedbackBlock label="Next test" value={summary.next_test} />
    </div>
  );
}
