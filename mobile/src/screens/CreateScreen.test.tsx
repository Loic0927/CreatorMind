import { useState } from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo, Alert } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useVideoPlayer } from "expo-video";
import App from "../../App";
import { getAIProcessingConsent, getConnection, publishPost } from "../services/api";
import { getSession } from "../services/auth";
import { CaptionResult, Draft } from "../types";
import { generateCaption } from "../services/caption";
import { CreateScreen } from "./CreateScreen";

jest.mock(
  "react-native-safe-area-context",
  () => jest.requireActual("react-native-safe-area-context/jest/mock").default,
);
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-video", () => ({
  VideoView: "VideoView",
  useVideoPlayer: jest.fn(() => ({ status: "readyToPlay", addListener: () => ({ remove: jest.fn() }) })),
}));
jest.mock("./HomeScreen", () => ({ HomeScreen: () => null }));
jest.mock("./TrackingReportScreen", () => ({ TrackingReportScreen: () => null }));
jest.mock("../services/auth", () => ({ getSession: jest.fn() }));
jest.mock("../config/environment", () => ({ CAPTION_MODE: "api" }));
jest.mock("../services/api", () => ({
  getConnection: jest.fn(),
  getAIProcessingConsent: jest.fn(),
  grantAIProcessingConsent: jest.fn(),
  publishPost: jest.fn(),
}));
jest.mock("../services/caption", () => ({
  CaptionGenerationError: class CaptionGenerationError extends Error {
    code = "caption_error";
  },
  generateCaption: jest.fn(),
}));

const initialDraft: Draft = {
  information: "A product update",
  goal: "Grow engagement",
  otherGoal: "",
  platform: "Instagram",
  platforms: ["Instagram"],
  hashtagCount: 5,
  useAccountContext: true,
  caption: "",
  hashtags: "",
  hasResults: false,
};

function Harness({ initial = initialDraft }: { initial?: Draft }) {
  const [draft, setDraft] = useState(initial);
  const [generating, setGenerating] = useState(false);
  return (
    <CreateScreen
      draft={draft}
      setDraft={setDraft}
      connection={{ connected: true, configured: true, status: "connected" }}
      accessToken="token"
      generating={generating}
      setGenerating={setGenerating}
    />
  );
}

describe("CreateScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAIProcessingConsent).mockResolvedValue({
      ai_processing_consented: true,
      ai_processing_consented_at: null,
    });
  });

  it("selects the same non-TikTok platform set as web and sends it to caption generation", async () => {
    jest.mocked(generateCaption).mockResolvedValue({ caption: "Caption", hashtags: "#postbridge" });
    const view = await render(<Harness />);

    await fireEvent.press(view.getByLabelText("Choose Social platforms"));
    expect(view.queryByText("TikTok")).toBeNull();
    await fireEvent.press(view.getByRole("checkbox", { name: "Twitter" }));
    await fireEvent.press(view.getByRole("checkbox", { name: "Facebook" }));
    await fireEvent.press(view.getByRole("button", { name: "Done" }));
    await fireEvent.press(view.getByText("Create caption"));

    await waitFor(() =>
      expect(generateCaption).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "Instagram",
          platforms: ["Instagram", "Twitter", "Facebook"],
        }),
        "token",
      ),
    );
  });

  it("covers the app while generating, restores the form on failure, and opens the video preview after retry", async () => {
    jest.mocked(getSession).mockResolvedValue({
      accessToken: "token",
      expiresAt: "2099-01-01T00:00:00Z",
      user: { id: "creator", email: "creator@example.com", ai_processing_consented: true },
    });
    jest.mocked(getConnection).mockResolvedValue({ connected: true, configured: true, status: "connected" });
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: "file:///reel.mp4",
          width: 720,
          height: 1280,
          type: "video",
          mimeType: "video/mp4",
          duration: 5000,
          base64: "AAAA",
        },
      ],
    });
    let finishGeneration!: (value: CaptionResult) => void;
    jest
      .mocked(generateCaption)
      .mockRejectedValueOnce(new Error("Try again"))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishGeneration = resolve;
        }),
      );
    jest.mocked(publishPost).mockResolvedValue({
      results: [{ platform: "Instagram", status: "published", message: "Post published" }],
    });

    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    const reduceMotion = jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    try {
      const view = await render(<App />);
      await fireEvent.press(await view.findByText("Create"));
      await fireEvent.press(view.getByRole("button", { name: /Choose an image or short video/ }));
      await view.findByText("Short video ready");
      await fireEvent.changeText(view.getByLabelText("Information"), "A product update");
      await fireEvent.press(view.getByRole("button", { name: "Create caption" }));
      await waitFor(() => expect(alert).toHaveBeenCalledWith("Generation failed", "Try again"));
      expect(view.getByDisplayValue("A product update")).toBeTruthy();

      await fireEvent.press(view.getByRole("button", { name: "Create caption" }));
      expect(view.getByRole("progressbar", { name: "Creating your post" })).toBeTruthy();
      expect(view.queryByLabelText("Information")).toBeNull();
      expect(view.queryByText("Settings")).toBeNull();

      await act(() => finishGeneration({ caption: "Generated caption", hashtags: "#postbridge" }));
      expect(view.queryByRole("progressbar")).toBeNull();
      expect(view.queryByLabelText("Information")).toBeNull();
      expect(view.queryByRole("button", { name: "Create caption" })).toBeNull();
      expect(useVideoPlayer).toHaveBeenCalledWith("file:///reel.mp4");
      expect(view.getByDisplayValue("Generated caption")).toBeTruthy();
      expect(view.getByDisplayValue("#postbridge")).toBeTruthy();

      await fireEvent.changeText(view.getByLabelText("Caption"), "Edited caption");
      await fireEvent.press(view.getByRole("button", { name: "Publish to Instagram" }));
      expect(publishPost).toHaveBeenCalledWith("token", {
        platforms: ["Instagram"],
        caption: "Edited caption",
        hashtags: "#postbridge",
        media: { mime_type: "video/mp4", data: "AAAA", duration_seconds: 5 },
      });
      await fireEvent.press(view.getByRole("button", { name: "Edit post details" }));
      expect(view.getByDisplayValue("A product update")).toBeTruthy();
      expect(view.getByText("Short video ready")).toBeTruthy();
    } finally {
      alert.mockRestore();
      reduceMotion.mockRestore();
    }
  });

  it("shows the selected image in the generated draft preview", async () => {
    const uri = "file:///post.jpg";
    const view = await render(
      <Harness initial={{ ...initialDraft, hasResults: true, mediaKind: "image", imageUri: uri }} />,
    );

    expect(view.getByRole("image", { name: "Post image preview" }).props.source).toEqual({ uri });
    expect(view.queryByLabelText("Information")).toBeNull();
  });
});
