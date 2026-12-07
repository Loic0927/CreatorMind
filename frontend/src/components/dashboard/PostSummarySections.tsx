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

export function PostSummarySections({ summary }: { summary: InstagramSummarySections }) {
  return (
    <div className="mt-3 space-y-3">
      <FeedbackBlock value={summary.headline} highlighted />
      <FeedbackBlock label="Content" value={summary.content} />
      <FeedbackBlock label="Performance" value={summary.performance} />
      <FeedbackBlock label="Caption & hashtags" value={summary.caption_hashtags} />
      {summary.audience_fit ? <FeedbackBlock label="Audience fit" value={summary.audience_fit} /> : null}
      <FeedbackBlock label="Comments" value={summary.comments} />
    </div>
  );
}
