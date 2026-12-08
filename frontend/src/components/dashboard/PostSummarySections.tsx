import type { CitedStatement, InstagramSummarySections } from "../../../../shared/api";
import { truncateQuotedAnchors } from "@/lib/instagram-report";

const blockClass = "rounded-xl p-4";
const labelClass = "text-[11px] font-black uppercase tracking-[.06em] text-primary";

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
