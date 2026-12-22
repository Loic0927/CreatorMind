import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { CreateTab } from "./CreateTab";
import { SettingsTab } from "./SettingsTab";
import { InsightsTab } from "./InsightsTab";
import {
  caption,
  connectInstagram,
  connectTikTok,
  disconnectInstagram,
  disconnectTikTok,
  getAccountContext,
  getConnection,
  getPublishingCapabilities,
  getTikTokConnection,
  publishPost,
  updateAccountContext,
} from "@/lib/postbridge";

const { accountContext } = vi.hoisted(() => ({
  accountContext: {
    account_theme: "",
    about_this_account: "A creator account",
    target_audience: "Interested viewers",
    tone_keys: ["warm", "direct"],
    tone_other: "",
    content_formats: ["image"],
    caption_language: "auto",
    primary_category: "education",
    primary_category_other: "",
    audience_age_ranges: ["18_24"],
    preferred_hashtags: ["#creator"],
  },
}));

vi.mock("@/lib/postbridge", () => ({
  ApiError: class ApiError extends Error {},
  getPublishingCapabilities: vi.fn().mockResolvedValue({ items: [] }),
  publishPost: vi.fn(),
  caption: vi.fn(),
  getConnection: vi.fn().mockResolvedValue({ connected: false, configured: true }),
  getTikTokConnection: vi.fn().mockResolvedValue({ connected: false, configured: true }),
  getAccountContext: vi.fn().mockResolvedValue(accountContext),
  getAIProcessingConsent: vi.fn().mockResolvedValue({
    ai_processing_consented: true,
    ai_processing_consented_at: "2026-11-22T00:00:00Z",
  }),
  grantAIProcessingConsent: vi.fn(),
  revokeAIProcessingConsent: vi.fn(),
  updateAccountContext: vi.fn().mockImplementation(async (_session, value) => value),
  connectInstagram: vi.fn(),
  disconnectInstagram: vi.fn(),
  connectTikTok: vi.fn(),
  disconnectTikTok: vi.fn(),
  logout: vi.fn(),
  deleteAccount: vi.fn(),
  getAccountInsights: vi.fn().mockResolvedValue({
    highlights: [],
    next_post_suggestion: null,
    performance_posts: [],
    needs_refresh_after_hours: 6,
    sync_status: "ok",
  }),
  refreshTrackedPost: vi.fn(),
}));

const session = { accessToken: "token", expiresAt: "2099-01-01", user: { id: "user", email: "creator@example.com" } };
const axeRules = { "color-contrast": { enabled: false } };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function prepareInstagramShare() {
  vi.mocked(getPublishingCapabilities).mockResolvedValueOnce({ items: [{ platform: "Instagram", available: true }] });
  vi.mocked(caption).mockResolvedValueOnce({ caption: "Generated caption", hashtags: "#creator" });
  const user = userEvent.setup();
  const { container } = render(<CreateTab session={session} />);
  const fileInput = container.querySelector<HTMLInputElement>("input[type=file]");
  if (!fileInput) throw new Error("Create media input was not rendered.");
  await user.upload(fileInput, new File(["image"], "post.png", { type: "image/png" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Create caption" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Create caption" }));
  const share = await screen.findByRole("button", { name: "Share to Instagram" });
  await waitFor(() => expect(share).toBeEnabled());
  return { user, share };
}

describe("selection controls on active pages", () => {
  it.each([
    ["Create", () => <CreateTab session={session} />],
    ["Settings", () => <SettingsTab session={session} onLogout={() => {}} />],
    ["Insights", () => <InsightsTab session={session} onOpen={() => {}} />],
  ])("%s has no automated axe violations", async (_name, Page) => {
    const { container } = render(<Page />);
    await waitFor(() => expect(container.querySelector(".unified-select-trigger")).toBeTruthy());
    const result = await axe.run(container, { rules: axeRules });
    expect(result.violations).toEqual([]);
  });

  it("preserves Settings storage keys and values through a save round trip", async () => {
    vi.mocked(getAccountContext).mockResolvedValueOnce(structuredClone(accountContext));
    const user = userEvent.setup();
    render(<SettingsTab session={session} onLogout={() => {}} />);
    const save = await screen.findByRole("button", { name: "Save settings" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(updateAccountContext).toHaveBeenCalledWith(session, accountContext);
    expect(Object.keys(vi.mocked(updateAccountContext).mock.calls.at(-1)?.[1] ?? {}).sort()).toEqual(
      Object.keys(accountContext).sort(),
    );
  });

  it("keeps legal links at the bottom of Settings without an AI processing panel", async () => {
    render(<SettingsTab session={session} onLogout={() => {}} />);
    await screen.findByRole("button", { name: "Save settings" });

    expect(screen.queryByRole("heading", { name: "AI processing" })).not.toBeInTheDocument();
    const legalNav = screen.getByRole("navigation", { name: "Legal pages" });
    const links = within(legalNav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Restrictions", "/restrictions"],
    ]);
    expect(legalNav).toHaveTextContent(/^Privacy\s*Terms\s*Restrictions$/);
  });

  it("shows the TikTok login control and explains when Login Kit is not configured", async () => {
    vi.mocked(getTikTokConnection).mockResolvedValueOnce({ connected: false, configured: false });
    render(<SettingsTab session={session} onLogout={() => {}} />);

    const connect = await screen.findByRole("button", { name: "Log in to TikTok" });
    expect(connect).toBeDisabled();
    expect(
      screen.getByText("TikTok Login Kit must be configured before you can connect an account."),
    ).toBeInTheDocument();
  });

  it.each([
    ["Instagram", getConnection, disconnectInstagram, connectInstagram],
    ["TikTok", getTikTokConnection, disconnectTikTok, connectTikTok],
  ] as const)("shows Log in after logging out of %s", async (platform, getConnection, disconnect, connect) => {
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );
    vi.mocked(getConnection).mockResolvedValueOnce({ connected: true, configured: true });
    vi.mocked(disconnect).mockResolvedValueOnce({ disconnected: true });
    vi.mocked(connect).mockRejectedValueOnce(new Error("Authorization unavailable"));
    const user = userEvent.setup();
    render(<SettingsTab session={session} onLogout={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: `Log out of ${platform}` }));
    expect(disconnect).toHaveBeenCalledWith(session);
    const logIn = await screen.findByRole("button", { name: `Log in to ${platform}` });
    expect(logIn).toHaveTextContent("Log in");
    await user.click(logIn);
    expect(connect).toHaveBeenCalledWith(session);
  });

  it("uses the dedicated content widths for Create, Insights, and Settings", async () => {
    const create = render(<CreateTab session={session} />);
    const createLayout = screen.getByRole("region", { name: "Create" }).className;
    expect(screen.queryByRole("heading", { name: "Create post" })).not.toBeInTheDocument();
    create.unmount();
    const settings = render(<SettingsTab session={session} onLogout={() => {}} />);
    const settingsLayout = settings.container.firstElementChild?.className;
    settings.unmount();
    const insights = render(<InsightsTab session={session} onOpen={() => {}} />);
    await screen.findByRole("table", { name: "Posts" });
    const insightsLayout = insights.container.firstElementChild?.className;
    expect({ createLayout, settingsLayout, insightsLayout }).toMatchInlineSnapshot(`
      {
        "createLayout": "mx-auto w-full max-w-4xl scroll-mt-20 focus:outline-none lg:w-4/5 lg:max-w-[44.8rem] lg:scroll-mt-7",
        "insightsLayout": "mx-auto w-full max-w-[880px]",
        "settingsLayout": "mx-auto w-full lg:w-[80%]",
      }
    `);
  });

  it("blocks the page while creating and replaces the form with the preview on success", async () => {
    let completeCaption: (value: { caption: string; hashtags: string }) => void = () => {};
    vi.mocked(caption).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeCaption = resolve;
        }),
    );
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    onTestFinished(() => {
      scrollIntoView.mockRestore();
    });
    const user = userEvent.setup();

    render(<CreateTab session={session} />);
    await user.type(screen.getByPlaceholderText(/Tell me about your post/i), "A new post");
    await user.click(screen.getByRole("button", { name: "Create caption" }));

    expect(await screen.findByRole("dialog", { name: "Creating your post" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    expect(screen.getByRole("button", { name: /Creating/i })).toBeDisabled();

    await act(async () => {
      completeCaption({ caption: "Generated caption", hashtags: "#creator" });
    });

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Creating your post" })).not.toBeInTheDocument());
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" }));
    expect(document.body.style.overflow).toBe("");
    expect(screen.getByRole("heading", { name: "Post preview" })).toHaveFocus();
    expect(screen.getByText("Generated caption")).toBeInTheDocument();
    expect(screen.getByText("#creator")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create caption" })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Tell me about your post/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit inputs" }));
    expect(screen.getByPlaceholderText(/Tell me about your post/i)).toHaveValue("A new post");
    await user.click(screen.getByRole("button", { name: "View last preview" }));
    expect(screen.getByText("Generated caption")).toBeInTheDocument();
  });

  it("shows the selected image above the copy and shares the edited preview", async () => {
    vi.mocked(publishPost).mockResolvedValueOnce({
      results: [{ platform: "Instagram", status: "failed", message: "Publication status" }],
    });
    const { user, share } = await prepareInstagramShare();
    const image = screen.getByRole("img", { name: "Post preview image" });
    expect(image).toHaveAttribute("src", "data:image/png;base64,aW1hZ2U=");
    expect(
      image.compareDocumentPosition(screen.getByText("Generated caption")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByLabelText("Choose an image or short video")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit caption & hashtags" }));
    const captionInput = screen.getByRole("textbox", { name: "Caption" });
    await user.clear(captionInput);
    await user.type(captionInput, "Edited caption");
    const hashtags = screen.getByRole("textbox", { name: "Hashtags" });
    await user.clear(hashtags);
    await user.type(hashtags, "#edited");
    await user.click(screen.getByRole("button", { name: "Done editing" }));
    expect(screen.getByText("Edited caption")).toBeInTheDocument();
    expect(screen.getByText("#edited")).toBeInTheDocument();
    await user.click(share);
    expect(publishPost).toHaveBeenLastCalledWith(session, {
      platforms: ["Instagram"],
      caption: "Edited caption",
      hashtags: "#edited",
      image: { mime_type: "image/png", data: "aW1hZ2U=" },
    });
    await screen.findByText("Publication status");
  });

  it("carries a playable video into the preview with the generated copy", async () => {
    vi.mocked(caption).mockResolvedValueOnce({ caption: "Video caption", hashtags: "#video" });
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = () => "blob:video-metadata";
        static revokeObjectURL = vi.fn();
      },
    );
    const nativeSetSource = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src")?.set;
    const setSource = vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(function (
      this: HTMLMediaElement,
      source: string,
    ) {
      nativeSetSource?.call(this, source);
      if (source === "blob:video-metadata") {
        Object.defineProperty(this, "duration", { value: 12 });
        queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
      }
    });
    onTestFinished(() => {
      setSource.mockRestore();
    });
    const user = userEvent.setup();
    render(<CreateTab session={session} />);
    await user.upload(
      screen.getByLabelText("Choose an image or short video"),
      new File(["video"], "post.mp4", { type: "video/mp4" }),
    );
    const submit = screen.getByRole("button", { name: "Create caption" });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    const video = await screen.findByLabelText("Post preview video");
    expect(video).toHaveAttribute("src", "data:video/mp4;base64,dmlkZW8=");
    expect(video).toHaveAttribute("controls");
    expect(
      video.compareDocumentPosition(screen.getByText("Video caption")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("#video")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share to Instagram" })).toBeDisabled();
    expect(caption).toHaveBeenLastCalledWith(
      session,
      expect.objectContaining({ media: { mime_type: "video/mp4", data: "dmlkZW8=", duration_seconds: 12 } }),
    );
  });

  it("preserves the form when caption generation fails", async () => {
    vi.mocked(caption).mockRejectedValueOnce(new Error("Could not generate this caption."));
    const user = userEvent.setup();
    render(<CreateTab session={session} />);
    const information = screen.getByPlaceholderText(/Tell me about your post/i);
    await user.type(information, "A brief to keep");
    await user.click(screen.getByRole("button", { name: "Create caption" }));
    expect(await screen.findByText("Could not generate this caption.")).toBeInTheDocument();
    expect(information).toHaveValue("A brief to keep");
    expect(screen.getByRole("button", { name: "Create caption" })).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "Post preview" })).not.toBeInTheDocument();
  });

  it("plays the PNG animation while sharing, then opens the published post in the same tab", async () => {
    let completePublication: (value: Awaited<ReturnType<typeof publishPost>>) => void = () => {};
    vi.mocked(publishPost).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completePublication = resolve;
        }),
    );
    const openLink = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    onTestFinished(() => {
      openLink.mockRestore();
    });
    const { user, share } = await prepareInstagramShare();
    await user.click(share);

    const dialog = screen.getByRole("dialog", { name: "Publishing to Instagram" });
    expect(dialog.querySelectorAll('img[src^="/loading/fps"]')).toHaveLength(10);
    expect(share).toBeDisabled();
    expect(openLink).not.toHaveBeenCalled();

    const permalink = "https://www.instagram.com/p/example/";
    await act(async () => {
      completePublication({
        results: [{ platform: "Instagram", status: "published", message: "Published successfully.", permalink }],
      });
    });

    expect(screen.queryByRole("dialog", { name: "Publishing to Instagram" })).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "View post on Instagram" });
    expect(link).toHaveAttribute("href", permalink);
    expect(link).not.toHaveAttribute("target");
    expect(openLink).toHaveBeenCalledOnce();
    expect(openLink.mock.contexts[0]).toBe(link);
  });

  it.each([
    ["failed", "https://www.instagram.com/p/example/"],
    ["publishing", "https://www.instagram.com/p/example/"],
    ["published", undefined],
    ["published", "javascript:void(0)"],
  ] as const)("stays on Create for a %s result without a confirmed, safe post link", async (status, permalink) => {
    vi.mocked(publishPost).mockResolvedValueOnce({
      results: [{ platform: "Instagram", status, message: "Publication status", permalink }],
    });
    const openLink = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    onTestFinished(() => {
      openLink.mockRestore();
    });
    const { user, share } = await prepareInstagramShare();
    await user.click(share);

    expect(await screen.findByText("Publication status")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Publishing to Instagram" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View post on Instagram" })).not.toBeInTheDocument();
    expect(openLink).not.toHaveBeenCalled();
  });
});
