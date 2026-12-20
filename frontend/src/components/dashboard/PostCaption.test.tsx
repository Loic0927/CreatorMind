import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, onTestFinished, vi } from "vitest";
import { layoutHashtags, splitPostCaption } from "../../../../shared/postCaption";
import { PostCaption } from "./PostCaption";

it("separates inline and trailing hashtags while keeping line breaks and URL fragments", () => {
  expect(splitPostCaption("Magic #手品#Furry 🪄\nWatch https://example.test/reel#clip\n#creator #手品")).toEqual({
    caption: "Magic 🪄\nWatch https://example.test/reel#clip",
    hashtags: ["#手品", "#Furry", "#creator", "#手品"],
  });
  expect(splitPostCaption("#旅行 #週末")).toEqual({ caption: "", hashtags: ["#旅行", "#週末"] });
});

it("keeps two rows of chips and reserves space for More only when needed", () => {
  expect(layoutHashtags(100, [45, 45, 45, 45], 40, 6)).toEqual({ count: 4, hasMore: false });
  expect(layoutHashtags(100, [45, 45, 45, 45, 45], 40, 6)).toEqual({ count: 3, hasMore: true });
  expect(layoutHashtags(100, [150], 40, 6)).toEqual({ count: 1, hasMore: true });
});

it("reveals the full caption and hidden hashtags on hover or activation", async () => {
  const caption = "A caption too long to fit the compact row";
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = this.hasAttribute("data-hashtag") ? 48 : this.hasAttribute("data-hashtag-more") ? 44 : 100;
    return { width } as DOMRect;
  });
  onTestFinished(() => {
    rect.mockRestore();
  });
  const user = userEvent.setup();
  render(<PostCaption value={caption + " #one #two #three #four #five"} fallback="Instagram post" />);

  const captionButton = screen.getByRole("button", { name: caption });
  Object.defineProperty(captionButton, "scrollWidth", { value: 210 });
  expect(captionButton).toHaveClass("truncate");

  await user.hover(captionButton);
  expect(screen.getAllByText(caption)).toHaveLength(2);
  await user.unhover(captionButton);
  expect(screen.getAllByText(caption)).toHaveLength(1);
  await user.click(captionButton);
  expect(captionButton).toHaveAttribute("aria-expanded", "true");
  expect(captionButton).toHaveClass("whitespace-pre-wrap");

  const hashtags = screen.getByRole("group", { name: "Hashtags" });
  const more = screen.getByRole("button", { name: "Show all hashtags" });
  expect(screen.getAllByText("#five")).toHaveLength(1); // The hidden measurement copy.
  await user.hover(more);
  expect(screen.getAllByText("#five")).toHaveLength(2);
  await user.unhover(hashtags);
  await user.click(more);
  expect(screen.getByRole("button", { name: "Show fewer hashtags" })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getAllByText("#five").some((tag) => !tag.closest('[aria-hidden="true"]'))).toBe(true);
});
