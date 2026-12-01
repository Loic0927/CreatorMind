import { render } from "@testing-library/react-native";
import { SettingsScreen } from "./SettingsScreen";
import { getConnection, getTikTokConnection } from "../services/api";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(), maybeCompleteAuthSession: jest.fn() }));
jest.mock("../services/api", () => ({
  connectInstagram: jest.fn(),
  deleteAccount: jest.fn(),
  disconnectInstagram: jest.fn(),
  disconnectTikTok: jest.fn(),
  getConnection: jest.fn(),
  getTikTokConnection: jest.fn(),
}));

describe("SettingsScreen", () => {
  it("shows plain legal links at the bottom without an AI processing container", async () => {
    jest.mocked(getConnection).mockResolvedValue({
      connected: false,
      configured: true,
      status: "not_connected",
    });
    jest.mocked(getTikTokConnection).mockResolvedValue({
      connected: false,
      configured: true,
      status: "not_connected",
    });
    const view = await render(
      <SettingsScreen
        email="creator@example.com"
        accessToken="token"
        onLogout={jest.fn()}
        onAccountDeleted={jest.fn()}
      />,
    );

    expect(await view.findByText("Signed in as")).toBeTruthy();
    expect(view.getByText("Instagram connection")).toBeTruthy();
    expect(view.getByText("TikTok connection")).toBeTruthy();
    expect(view.getByText("Connect TikTok")).toBeTruthy();
    expect(view.queryByText("AI processing")).toBeNull();
    expect(view.getByRole("link", { name: "Privacy" })).toBeTruthy();
    expect(view.getByRole("link", { name: "Terms" })).toBeTruthy();
  });

  it("matches the connected TikTok account panel from web", async () => {
    jest.mocked(getConnection).mockResolvedValue({
      connected: false,
      configured: true,
      status: "not_connected",
    });
    jest.mocked(getTikTokConnection).mockResolvedValue({
      connected: true,
      configured: true,
      status: "connected",
      display_name: "creator",
      updated_at: "2026-12-01T02:00:00Z",
    });

    const view = await render(
      <SettingsScreen
        email="creator@example.com"
        accessToken="token"
        onLogout={jest.fn()}
        onAccountDeleted={jest.fn()}
      />,
    );

    expect(await view.findByText("@creator")).toBeTruthy();
    expect(view.getByText(/Last synced/)).toBeTruthy();
    expect(view.getAllByText("Log out")).toHaveLength(2);
    expect(view.queryByText("Disconnect")).toBeNull();
    expect(view.queryByText("Refresh connection")).toBeNull();
  });
});
