import { fireEvent, render } from "@testing-library/react-native";
import { getTikTokTrackedPosts, refreshTikTokTrackedPost } from "../services/api";
import { TikTokInsightsScreen } from "./TikTokInsightsScreen";

jest.mock("../services/api", () => ({
  getTikTokTrackedPosts: jest.fn(),
  refreshTikTokTrackedPost: jest.fn(),
}));

it("shows TikTok views ranks independently of row order and reloads them after refresh", async () => {
  const recent = {
    id: "recent",
    video_id: "recent",
    caption: "Recent post",
    created_at: "2026-12-07T00:00:00Z",
    views: 100,
    rank: null,
  };
  const older = { ...recent, id: "older", video_id: "older", created_at: "2026-12-06T00:00:00Z", rank: 2 };
  jest
    .mocked(getTikTokTrackedPosts)
    .mockResolvedValueOnce({ items: [recent, older] })
    .mockResolvedValueOnce({
      items: [
        { ...recent, rank: 1 },
        { ...older, rank: 3 },
      ],
    });
  jest.mocked(refreshTikTokTrackedPost).mockResolvedValueOnce(recent);

  const view = await render(
    <TikTokInsightsScreen accessToken="token" onOpen={jest.fn()} onPlatformChange={jest.fn()} />,
  );
  expect(await view.findByText("#2")).toBeTruthy();
  expect(view.getByText("–")).toBeTruthy();
  expect(view.queryByText("#1")).toBeNull();

  await fireEvent.press(view.getAllByText("Refresh")[0], { stopPropagation: jest.fn() });

  expect(await view.findByText("#3")).toBeTruthy();
  expect(view.getByText("#1")).toBeTruthy();
  expect(view.queryByText("–")).toBeNull();
  expect(refreshTikTokTrackedPost).toHaveBeenCalledWith("token", recent.id);
});
