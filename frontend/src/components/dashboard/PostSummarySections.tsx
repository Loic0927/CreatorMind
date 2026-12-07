import type { CitedStatement, InstagramSummarySections } from "../../../../shared/api";

export function FeedbackBlock({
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

const postTypeLabels = {
  share_driven: "Share-driven",
  save_driven: "Save-driven",
  conversation: "Conversation",
  like_driven: "Like-driven",
  unknown: null,
} satisfies Record<InstagramSummarySections["post_type"], string | null>;

export function PostSummarySections({
  summary,
  pendingLabel,
}: {
  summary: InstagramSummarySections;
  pendingLabel?: string;
}) {
  const postType = postTypeLabels[summary.post_type];
  return (
    <div className="mt-3 space-y-3">
      {pendingLabel ? (
        <p role="status" className="text-sm text-muted">
          {pendingLabel}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start gap-2 rounded-xl bg-selected p-4">
        <p className="min-w-0 flex-1 text-sm font-semibold text-ink">{summary.verdict}</p>
        {postType ? (
          <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-primary">{postType}</span>
        ) : null}
      </div>
      <div className="rounded-xl bg-subtle p-4">
        <h3 className="text-[11px] font-black uppercase tracking-[.06em] text-primary">Key insights</h3>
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
        <FeedbackBlock label="Worked" value={summary.worked} />
        <FeedbackBlock label="Improve" value={summary.improve} />
      </div>
      <FeedbackBlock label="Next test" value={summary.next_test} />
      <div className="space-y-1 text-xs leading-5 text-muted">
        <p>{summary.hashtags_note}</p>
        <p>{summary.comments_note}</p>
      </div>
    </div>
  );
}
