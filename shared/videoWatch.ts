import type { PostAnalysisView } from "./api";

export const videoWatchLabel = "Avg. watch / Completion (est.)";

export function formatVideoWatch(watch: NonNullable<PostAnalysisView["video_watch"]>) {
  const seconds = (value: number | null) => (value === null ? "—" : `${value.toFixed(1).replace(/\.0$/, "")} s`);
  const ratio = watch.estimated_watch_pct;
  const percent =
    ratio === null
      ? "—"
      : `${watch.includes_replays && Number(ratio.toFixed(1)) === 100 ? ratio : ratio.toFixed(1).replace(/\.0$/, "")}%`;
  const replays = watch.includes_replays ? " · Includes replays" : "";
  return `${seconds(watch.average_watch_seconds)} / ${seconds(watch.duration_seconds)} · ${percent}${replays}`;
}
