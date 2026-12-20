const hashtagTokens = new RegExp(
  "(?:https?://|www\\.)\\S+|(^|[^\\p{L}\\p{M}\\p{N}_/#])((?:#[\\p{L}\\p{M}\\p{N}_]+)+)",
  "giu",
);

export function splitPostCaption(value?: string | null) {
  const hashtags: string[] = [];
  const caption = (value ?? "").replace(hashtagTokens, (match, prefix, tags?: string) => {
    if (!tags) return match;
    tags
      .slice(1)
      .split("#")
      .forEach((tag) => hashtags.push("#" + tag));
    return prefix;
  });
  return {
    caption: hashtags.length
      ? caption
          .replace(/[^\S\r\n]+$/gm, "")
          .replace(/[^\S\r\n]{2,}/g, " ")
          .trim()
      : caption.trim(),
    hashtags,
  };
}

export function layoutHashtags(width: number, chipWidths: number[], moreWidth: number, gap: number) {
  const hasClippedTag = chipWidths.some((chipWidth) => chipWidth > width);
  let row = 1;
  let rowWidth = 0;
  let countWithMore = 0;
  for (let index = 0; index < chipWidths.length; index++) {
    const chipWidth = Math.min(chipWidths[index], width);
    const nextWidth = rowWidth + (rowWidth ? gap : 0) + chipWidth;
    if (nextWidth > width && rowWidth) {
      if (row === 2) return { count: countWithMore, hasMore: true };
      row = 2;
      rowWidth = chipWidth;
    } else {
      rowWidth = nextWidth;
    }
    if (row === 1 || rowWidth + gap + moreWidth <= width) countWithMore = index + 1;
  }
  return { count: hasClippedTag ? countWithMore : chipWidths.length, hasMore: hasClippedTag };
}
