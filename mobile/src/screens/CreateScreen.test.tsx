import { useState } from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Draft } from "../types";
import { generateCaption } from "../services/caption";
import { CreateScreen } from "./CreateScreen";

jest.mock("../config/environment", () => ({ CAPTION_MODE: "local" }));
jest.mock("../services/api", () => ({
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

function Harness() {
  const [draft, setDraft] = useState(initialDraft);
  return (
    <CreateScreen
      draft={draft}
      setDraft={setDraft}
      connection={{ connected: true, configured: true, status: "connected" }}
      accessToken="token"
    />
  );
}

describe("CreateScreen platforms", () => {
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
});
