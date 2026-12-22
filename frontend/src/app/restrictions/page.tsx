import type { Metadata } from "next";
import { LegalList, LegalPage, LegalSection } from "../../components/LegalPage";
import { restrictionsContent } from "./content";

export const metadata: Metadata = {
  title: `${restrictionsContent.title} | Post Bridge`,
  description: restrictionsContent.description,
};

export default function RestrictionsPage() {
  const content = restrictionsContent;

  return (
    <LegalPage
      title={content.title}
      summary={content.summary.map((item) => (
        <li key={item}>{item}</li>
      ))}
      lastUpdated={content.lastUpdated}
      emailOnly
    >
      {content.platforms.map(({ name, available, unavailable }) => (
        <LegalSection key={name} title={name}>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-4">
              <h3 className="font-bold text-ink">{content.availableHeading}</h3>
              <LegalList>
                {available.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </LegalList>
            </div>
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-4">
              <h3 className="font-bold text-ink">{content.unavailableHeading}</h3>
              <ul className="list-disc space-y-3 pl-5">
                {unavailable.map(({ label, impact }) => (
                  <li key={label}>
                    <strong className="font-bold text-ink">{label}</strong>
                    <p>{impact}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </LegalSection>
      ))}
      <LegalSection title={content.plannedHeading}>
        <ul className="grid gap-3 sm:grid-cols-3">
          {content.plannedPlatforms.map((platform) => (
            <li key={platform} className="rounded-xl border border-line bg-canvas px-4 py-3">
              <span className="block font-bold text-ink">{platform}</span>
              <span className="block text-sm">{content.plannedStatus}</span>
            </li>
          ))}
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
