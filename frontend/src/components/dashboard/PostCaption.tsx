"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { layoutHashtags, splitPostCaption } from "../../../../shared/postCaption";

const captionClass = "text-[17px] font-black lg:text-lg";
const chipClass = "flex shrink-0 items-center rounded-full bg-selected px-2.5 text-xs font-semibold text-selected-ink";
const hoverClass =
  "absolute inset-x-0 top-full z-10 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-3 shadow-float";

function hashtagChips(hashtags: string[], expanded = false) {
  return hashtags.map((tag, index) => (
    <span key={`${index}-${tag}`} className={`${chipClass} max-w-full ${expanded ? "min-h-6 py-1" : "h-6"}`}>
      <span className={expanded ? "break-all" : "truncate"}>{tag}</span>
    </span>
  ));
}

export function PostCaption({ value, fallback }: { value?: string | null; fallback: string }) {
  const { caption, hashtags } = useMemo(() => splitPostCaption(value), [value]);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [hashtagsExpanded, setHashtagsExpanded] = useState(false);
  const [hovered, setHovered] = useState<"caption" | "hashtags" | null>(null);
  const [layout, setLayout] = useState<{ count: number; hasMore: boolean } | null>(null);
  const captionButton = useRef<HTMLButtonElement>(null);
  const measurements = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const row = measurements.current;
    if (!row) return;
    const chips = Array.from(row.querySelectorAll<HTMLElement>("[data-hashtag]"));
    const more = row.querySelector<HTMLElement>("[data-hashtag-more]");
    if (!more) return;

    const update = () => {
      const width = row.getBoundingClientRect().width;
      if (!width) return;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const widths = chips.map((chip) => chip.getBoundingClientRect().width);
      const next = layoutHashtags(width, widths, more.getBoundingClientRect().width, gap);
      setLayout((current) => (current?.count === next.count && current.hasMore === next.hasMore ? current : next));
    };
    const observer = new ResizeObserver(update);
    observer.observe(row);
    for (const chip of [...chips, more]) observer.observe(chip);
    update();
    return () => observer.disconnect();
  }, [hashtags]);

  const { count: collapsedCount, hasMore } = layout ?? { count: 1, hasMore: hashtags.length > 1 };
  const visible = hashtagsExpanded ? hashtags : hashtags.slice(0, collapsedCount);

  return (
    <div
      className="min-w-0"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setHovered(null);
        setCaptionExpanded(false);
        setHashtagsExpanded(false);
      }}
    >
      {caption ? (
        <div
          className="relative"
          onPointerEnter={(event) => {
            const button = captionButton.current;
            if (
              event.pointerType === "mouse" &&
              !captionExpanded &&
              button &&
              (button.scrollWidth > button.clientWidth || caption.includes("\n"))
            ) {
              setHovered("caption");
            }
          }}
          onPointerLeave={() => setHovered(null)}
        >
          <button
            ref={captionButton}
            type="button"
            aria-expanded={captionExpanded}
            className={`block w-full text-left ${captionClass} ${captionExpanded ? "whitespace-pre-wrap break-words" : "truncate"}`}
            onClick={() => {
              setHovered(null);
              setCaptionExpanded(!captionExpanded);
            }}
          >
            {caption}
          </button>
          {hovered === "caption" && !captionExpanded && (
            <p aria-hidden="true" className={`${hoverClass} whitespace-pre-wrap break-words text-sm`}>
              {caption}
            </p>
          )}
        </div>
      ) : (
        <p className={`${captionClass} truncate`}>{fallback}</p>
      )}
      {hashtags.length > 0 && (
        <div
          role="group"
          aria-label="Hashtags"
          className="relative mt-2"
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse" && hasMore && !hashtagsExpanded) setHovered("hashtags");
          }}
          onPointerLeave={() => setHovered(null)}
        >
          <div
            ref={measurements}
            aria-hidden="true"
            className="pointer-events-none invisible absolute inset-x-0 top-0 flex gap-1.5 overflow-hidden"
          >
            {hashtags.map((tag, index) => (
              <span key={`${index}-${tag}`} data-hashtag className={`${chipClass} h-6`}>
                <span className="truncate">{tag}</span>
              </span>
            ))}
            <span data-hashtag-more className={`${chipClass} h-6`}>
              More
            </span>
          </div>
          <div className={`flex flex-wrap gap-1.5 ${hashtagsExpanded ? "" : "max-h-[3.375rem] overflow-hidden"}`}>
            {hashtagChips(visible, hashtagsExpanded)}
            {(hasMore || hashtagsExpanded) && (
              <button
                type="button"
                aria-label={hashtagsExpanded ? "Show fewer hashtags" : "Show all hashtags"}
                aria-expanded={hashtagsExpanded}
                className={`${chipClass} h-6 hover:bg-line-strong`}
                onClick={() => {
                  setHovered(null);
                  setHashtagsExpanded(!hashtagsExpanded);
                }}
              >
                {hashtagsExpanded ? "Less" : "More"}
              </button>
            )}
          </div>
          {hovered === "hashtags" && hasMore && !hashtagsExpanded && (
            <div aria-hidden="true" className={`${hoverClass} flex flex-wrap gap-1.5`}>
              {hashtagChips(hashtags, true)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
