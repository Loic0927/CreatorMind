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

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-canvas-gradient bg-fixed px-5 py-12 text-ink sm:px-8">
      <article className="mx-auto max-w-3xl rounded-3xl border border-line bg-surface p-6 shadow-soft sm:p-10">
        <Link href="/" className="text-sm font-bold text-primary-hover hover:underline">Post Bridge</Link>
        <h1 className="mt-5 text-4xl font-black">{title}</h1>
        <p className="mt-3 text-ink-soft">Last updated {LEGAL_LAST_UPDATED}</p>
        <div className="mt-9 space-y-7">{children}</div>
        <nav aria-label="Legal pages" className="mt-9 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-5 text-sm font-bold text-primary-hover">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/data-deletion">Data Deletion Instructions</Link>
        </nav>
      </article>
    </main>
  );
}
