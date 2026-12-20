import { fireEvent, render } from "@testing-library/react-native";
import { PostCaption } from "./PostCaption";

it("separates the caption and reveals the full caption and hashtags when pressed", async () => {
  const caption = "A caption that extends past the first line on a narrow phone";
  const view = await render(<PostCaption value={caption + " #magic #手品 #video"} fallback="TikTok post" />);

  expect(view.getByText(caption)).toHaveProp("numberOfLines", 1);
  expect(view.getByText("#magic")).toBeTruthy();
  expect(view.queryByText("#video")).toBeNull();

  await fireEvent.press(view.getByText(caption));
  expect(view.getByText(caption).props.numberOfLines).toBeUndefined();
  await fireEvent.press(view.getByRole("button", { name: "Show all hashtags" }));
  expect(view.getByText("#手品")).toBeTruthy();
  expect(view.getByText("#video")).toBeTruthy();

  await fireEvent.press(view.getByRole("button", { name: "Show fewer hashtags" }));
  expect(view.queryByText("#video")).toBeNull();
});
