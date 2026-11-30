import { describe, expect, it } from "vitest";
import { parseSummary } from "./summary";

const completeSummary =
  "Diagnosis: Views are strong. Evidence: Views are strong. Comments are below the usual range. Hypothesis: A clear opening may attract viewers. Experiment: Keep the opening and ask one question. Measure: Compare comments on the next post. Do not change: The current opening.";

describe("parseSummary", () => {
  it("parses all six labelled sections", () => {
    expect(parseSummary(completeSummary)).toEqual({
      diagnosis: "Views are strong.",
      evidence: ["Comments are below the usual range."],
      hypothesis: "A clear opening may attract viewers.",
      experiment: "Keep the opening and ask one question.",
      measure: "Compare comments on the next post.",
      doNotChange: "The current opening.",
    });
  });

  it("splits multiple Evidence statements into separate items", () => {
    const result = parseSummary(
      "Diagnosis: Reach is unusual. Evidence: Reach is above peers. Saves are below peers. Shares are typical. Hypothesis: The format may affect saving. Experiment: Change the call to action. Measure: Compare saves next time. Do not change: Keep the topic stable.",
    );

    expect(result?.evidence).toEqual(["Reach is above peers.", "Saves are below peers.", "Shares are typical."]);
  });

  it("returns null when a required label is missing", () => {
    expect(
      parseSummary(
        "Diagnosis: Reach is unusual. Evidence: Reach is above peers. Hypothesis: The format may affect reach. Experiment: Change the opening. Do not change: Keep the topic stable.",
      ),
    ).toBeNull();
  });

  it("removes a repeated template prefix", () => {
    const result = parseSummary(
      "Diagnosis: Reach is unusual. Evidence: Reach is above peers. Hypothesis: The format may affect reach. Experiment: Change the opening. Measure: Compare reach next time. Do not change: Do not change multiple elements at once.",
    );

    expect(result?.doNotChange).toBe("multiple elements at once.");
  });

  it("removes Evidence that duplicates Diagnosis", () => {
    const result = parseSummary(
      "Diagnosis: Reach is above peers! Evidence: reach is above peers. Saves are typical. Hypothesis: The format may affect reach. Experiment: Change the opening. Measure: Compare reach next time. Do not change: Keep the topic stable.",
    );

    expect(result?.evidence).toEqual(["Saves are typical."]);
  });
});
