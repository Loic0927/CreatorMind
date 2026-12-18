import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  getTikTokConnection,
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
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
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

  it("keeps the surrounding page layout containers unchanged", async () => {
    const create = render(<CreateTab session={session} />);
    const createLayout = create.container.querySelector(".grid.items-start.gap-6.lg\\:grid-cols-2")?.className;
    create.unmount();
    const settings = render(<SettingsTab session={session} onLogout={() => {}} />);
    const settingsLayout = settings.container.firstElementChild?.className;
    settings.unmount();
    const insights = render(<InsightsTab session={session} onOpen={() => {}} />);
    const insightsLayout = insights.container.firstElementChild?.className;
    expect({ createLayout, settingsLayout, insightsLayout }).toMatchInlineSnapshot(`
      {
        "createLayout": "grid items-start gap-6 lg:grid-cols-2",
        "insightsLayout": "mx-auto w-full max-w-[880px]",
        "settingsLayout": "mx-auto w-full lg:w-[80%]",
      }
    `);
  });

  it("blocks the page while creating and scrolls to the caption result", async () => {
    let completeCaption: (value: { caption: string; hashtags: string }) => void = () => {};
    vi.mocked(caption).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeCaption = resolve;
        }),
    );
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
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
    scrollIntoView.mockRestore();
  });
});
