import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL_LAST_UPDATED } from "../lib/legal";

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-black text-ink">{title}</h2>
      <div className="space-y-3 leading-7 text-ink-soft">{children}</div>
    </section>
  );
}

function LegalCallout({ children }: { children: ReactNode }) {
  return <div className="space-y-3 rounded-xl border border-line bg-canvas p-4">{children}</div>;
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1 pl-5">{children}</ul>;
}

export function LegalEmail() {
  return (
    <a className="underline" href="mailto:0927bob@gmail.com">
      0927bob@gmail.com
    </a>
  );
}

export function LegalPage({
  title,
  summary,
  lastUpdated = LEGAL_LAST_UPDATED,
  emailOnly = false,
  children,
}: {
  title: string;
  summary: ReactNode;
  lastUpdated?: string;
  emailOnly?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-canvas-gradient bg-fixed px-5 py-12 text-ink sm:px-8">
      <article className="mx-auto max-w-[760px] rounded-3xl border border-line bg-surface p-6 shadow-soft sm:p-10">
        <Link href="/" className="text-sm font-bold text-primary-hover hover:underline">
          Post Bridge
        </Link>
        <h1 className="mt-5 text-4xl font-black">{title}</h1>
        <p className="mt-3 text-ink-soft">Last updated: {lastUpdated}</p>
        <p className="mt-1 text-ink-soft">
          Contact: <LegalEmail />
          {!emailOnly && " — WANG, WEI trading as Post Bridge, South Brisbane QLD 4101, Australia"}
        </p>
        <div className="mt-9 space-y-7">
          <LegalCallout>
            <LegalSection title="In short">
              <LegalList>{summary}</LegalList>
            </LegalSection>
          </LegalCallout>
          {children}
        </div>
        <nav
          aria-label="Legal pages"
          className="mt-9 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-5 text-sm font-bold text-primary-hover"
        >
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/data-deletion">Data Deletion Instructions</Link>
        </nav>
      </article>
    </main>
  );
}
