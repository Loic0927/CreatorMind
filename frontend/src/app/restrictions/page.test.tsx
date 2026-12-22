import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HomePage from "../page";
import RestrictionsPage from "./page";

describe("/restrictions", () => {
  it("renders the route with a review date and both availability columns for Instagram and TikTok", () => {
    render(<RestrictionsPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Restrictions" })).toBeInTheDocument();
    expect(screen.getByText(/^Last updated: \d{1,2} [A-Za-z]+ \d{4}$/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Instagram" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "TikTok" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3, name: "Available" })).toHaveLength(2);
    expect(screen.getAllByRole("heading", { level: 3, name: "Not available" })).toHaveLength(2);
  });

  it("links to Privacy, Terms and Restrictions in order in the home footer", () => {
    render(<HomePage />);

    const footer = screen.getByRole("navigation", { name: "Footer" });
    const footerLinks = within(footer).getAllByRole("link");
    expect(footerLinks.slice(0, 3).map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Restrictions", "/restrictions"],
    ]);
    expect(footer).not.toHaveTextContent(/[.·]/);
  });

  it("shows Facebook, Threads and X only as coming soon", () => {
    render(<RestrictionsPage />);

    for (const platform of ["Facebook", "Threads", "X"]) {
      const platformName = screen.getByText(platform, { exact: true });
      const platformMention = new RegExp(`\\b${platform}\\b`, "i");
      expect(platformName.closest("li")).toHaveTextContent(new RegExp(`^${platform}\\s*Coming soon$`));
      expect(screen.getAllByText(platformMention)).toEqual([platformName]);
      expect(screen.queryByRole("heading", { name: platform })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: platformMention })).not.toBeInTheDocument();
    }
  });
});
