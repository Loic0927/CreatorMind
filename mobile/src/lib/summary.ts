export type SummarySections = {
  diagnosis: string;
  evidence: string[];
  hypothesis: string;
  experiment: string;
  measure: string;
  doNotChange: string;
};

type SummaryField = keyof SummarySections;

const fieldsByLabel: Record<string, SummaryField> = {
  diagnosis: "diagnosis",
  evidence: "evidence",
  hypothesis: "hypothesis",
  experiment: "experiment",
  measure: "measure",
  "do not change": "doNotChange",
};

const labelsByField: Record<SummaryField, string> = {
  diagnosis: "Diagnosis",
  evidence: "Evidence",
  hypothesis: "Hypothesis",
  experiment: "Experiment",
  measure: "Measure",
  doNotChange: "Do not change",
};

const labelPattern = /(Diagnosis|Evidence|Hypothesis|Experiment|Measure|Do not change)\s*:/gi;

function stripRepeatedLabelPrefix(value: string, label: string) {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return value.replace(new RegExp(`^(?:${escapedLabel}\\s*:?\\s*)+`, "i"), "").trim();
}

function normalizedStatement(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s.,!?;:]+$/, "");
}

export function parseSummary(text: string): SummarySections | null {
  const matches = [...text.matchAll(labelPattern)];
  const sections: Partial<Record<SummaryField, string>> = {};

  matches.forEach((match, index) => {
    const field = fieldsByLabel[match[1].toLowerCase()];
    const label = labelsByField[field];
    const value = text.slice(match.index! + match[0].length, matches[index + 1]?.index ?? text.length).trim();

    if (value) sections[field] = stripRepeatedLabelPrefix(value, label);
  });

  const { diagnosis, hypothesis, experiment, measure, doNotChange } = sections;
  if (!diagnosis || !hypothesis || !experiment || !measure || !doNotChange) return null;

  const normalizedDiagnosis = normalizedStatement(diagnosis);
  const evidence = (sections.evidence ?? "")
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .map((item) => stripRepeatedLabelPrefix(item, "Evidence"))
    .filter(Boolean)
    .filter((item) => normalizedStatement(item) !== normalizedDiagnosis);

  return { diagnosis, evidence, hypothesis, experiment, measure, doNotChange };
}
