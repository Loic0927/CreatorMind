import { fireEvent, render } from "@testing-library/react-native";
import { Alert } from "react-native";
import { SettingsScreen } from "./SettingsScreen";
import {
  connectInstagram,
  disconnectInstagram,
  getAccountContext,
  getConnection,
  getTikTokConnection,
  updateAccountContext,
} from "../services/api";
import type { AccountContext } from "../types";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(), maybeCompleteAuthSession: jest.fn() }));
jest.mock("../services/api", () => ({
  connectInstagram: jest.fn(),
  deleteAccount: jest.fn(),
  disconnectInstagram: jest.fn(),
  disconnectTikTok: jest.fn(),
  getConnection: jest.fn(),
  getTikTokConnection: jest.fn(),
  getAccountContext: jest.fn(),
  updateAccountContext: jest.fn(),
}));

const context: AccountContext = {
  account_theme: "Coins",
  about_this_account: "Coin collecting",
  target_audience: "Collectors",
  tone_keys: ["warm", "direct"],
  tone_other: "",
  content_formats: ["reel_video"],
  caption_language: "english",
  primary_category: "education",
  primary_category_other: "",
  audience_age_ranges: ["25_34"],
  preferred_hashtags: ["#coins"],
};

describe("SettingsScreen", () => {
  beforeEach(() => {
    jest.mocked(getAccountContext).mockResolvedValue(context);
    jest.mocked(updateAccountContext).mockImplementation(async (_token, value) => value);
    jest.mocked(getConnection).mockResolvedValue({ connected: false, configured: true });
    jest.mocked(getTikTokConnection).mockResolvedValue({ connected: false, configured: true, status: "not_connected" });
  });

  it("loads Quick setup and saves edits without overwriting newer web-only settings", async () => {
    const latest = { ...context, preferred_hashtags: ["#new"], target_audience: "New collectors" };
    jest.mocked(getAccountContext).mockResolvedValueOnce(context).mockResolvedValueOnce(latest);
    const view = await render(
      <SettingsScreen
        email="creator@example.com"
        accessToken="token"
        onLogout={jest.fn()}
        onAccountDeleted={jest.fn()}
      />,
    );

    expect(await view.findByText("Reel / video")).toBeTruthy();
    expect(view.getByText("English")).toBeTruthy();
    expect(view.getByText("25–34")).toBeTruthy();
    await fireEvent.press(view.getByRole("button", { name: "Choose Tone" }));
    await fireEvent.press(view.getByRole("checkbox", { name: "Playful" }));
    expect(view.getByRole("checkbox", { name: "Educational" })).toBeDisabled();
    await fireEvent.press(view.getByRole("button", { name: "Done" }));
    await fireEvent.press(view.getByRole("button", { name: "Choose Primary category" }));
    await fireEvent.press(view.getByRole("radio", { name: "Other" }));
    await fireEvent.changeText(view.getByLabelText("Primary category other value"), "Coin collecting");
    const about = view.getByLabelText("About This Account");
    const audience = view.getByLabelText("Target Audience");
    expect(about.props.maxLength).toBe(3000);
    expect(audience.props.maxLength).toBe(2000);
    await fireEvent.changeText(about, "Rare coin stories");
    await fireEvent.changeText(view.getByLabelText("Preferred hashtags"), "##RARE coins!");
    await fireEvent.press(view.getByRole("button", { name: "Add hashtag" }));
    await fireEvent.press(view.getByRole("button", { name: "Remove #coins" }));
    await fireEvent.press(view.getAllByRole("button", { name: "Save settings" })[0]);

    expect(await view.findAllByText("Saved")).toHaveLength(2);
    expect(updateAccountContext).toHaveBeenCalledWith("token", {
      ...latest,
      tone_keys: ["warm", "direct", "playful"],
      primary_category: "other",
      primary_category_other: "Coin collecting",
      about_this_account: "Rare coin stories",
      preferred_hashtags: ["#RAREcoins"],
    });
  });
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

  it("matches the connected cards and offers mobile Instagram connection after logout", async () => {
    const instagram = {
      connected: true,
      configured: true,
      username: "coins",
      account_type: "MEDIA_CREATOR",
      last_synced_at: "2026-12-01",
    };
    jest
      .mocked(getConnection)
      .mockResolvedValueOnce(instagram)
      .mockResolvedValueOnce({ connected: false, configured: true, status: "not_connected" })
      .mockResolvedValueOnce(instagram);
    jest.mocked(disconnectInstagram).mockResolvedValue(undefined);
    jest.mocked(connectInstagram).mockResolvedValue(undefined);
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
    expect(view.getByText("@coins")).toBeTruthy();
    expect(view.queryByText(/Last synced|MEDIA_CREATOR|Reauthorize Instagram|Refresh connection/)).toBeNull();
    expect(view.getAllByText("Log out")).toHaveLength(3);
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
      void buttons?.find((button) => button.style === "destructive")?.onPress?.();
    });
    try {
      await fireEvent.press(view.getAllByRole("button", { name: "Log out" })[1]);
      await fireEvent.press(await view.findByRole("button", { name: "Connect Instagram" }));
      expect(disconnectInstagram).toHaveBeenCalledWith("token");
      expect(connectInstagram).toHaveBeenCalledWith("token");
      expect(await view.findByText("@coins")).toBeTruthy();
    } finally {
      alert.mockRestore();
    }
  });
});
