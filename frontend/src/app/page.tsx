import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "PostBridge | Create, publish and track your social posts",
  description:
    "PostBridge turns your media and a short brief into captions, publishes to your connected social accounts, and tracks each post's real results.",
};

const card = "rounded-[28px] border border-white/80 bg-white/95 shadow-[0_8px_24px_rgba(10,30,68,0.12)]";
const ctaPrimary =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-gradient-to-r from-[#4F8CFF] to-[#7553FF] px-6 text-base font-bold text-white shadow-[0_12px_30px_rgba(86,105,255,0.25)] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#076BD1]";
const ctaSecondary =
  "inline-flex min-h-12 items-center justify-center rounded-full border border-[#D3DEF3] bg-white px-6 text-base font-bold text-[#076BD1] transition hover:bg-[#DCEBFC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#076BD1]";

const iconProps = {
  width: 26,
  height: 26,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "#076BD1",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const features: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "Create",
    text: "Add a photo or short video and a brief. PostBridge writes the post for you.",
    icon: (
      <svg {...iconProps}>
        <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
        <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
      </svg>
    ),
  },
  {
    title: "Draft first",
    text: "Every post is saved as a draft. Edit, refine and come back whenever you like.",
    icon: (
      <svg {...iconProps}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
        <path d="M9 13h6M9 17h4" />
      </svg>
    ),
  },
  {
    title: "Publish",
    text: "Nothing goes live on its own. You pick the connected accounts and press publish.",
    icon: (
      <svg {...iconProps}>
        <path d="M22 2L11 13" />
        <path d="M22 2l-7 20-4-9-9-4z" />
      </svg>
    ),
  },
  {
    title: "Track",
    text: "See the real metrics for each post, pulled from the accounts you published to.",
    icon: (
      <svg {...iconProps}>
        <path d="M3 3v18h18" />
        <path d="M7 15l4-4 3 3 5-6" />
      </svg>
    ),
  },
];

const steps = [
  { title: "Connect", text: "Link the accounts you want to post to." },
  { title: "Create a draft", text: "Upload your media, write a short brief and review the result." },
  { title: "Publish", text: "Choose where it goes and publish when you are ready." },
  { title: "Review", text: "Open each post to see its real results over time." },
];

export default function HomePage() {
  const year = new Date().getFullYear();

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#E4F0FD] to-[#F2F1FA] text-[#0A1E44]">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        {/* Nav */}
        <header className="flex items-center justify-between gap-3 py-4">
          <Link href="/" className="flex items-center gap-2.5 text-xl font-black tracking-tight">
            <Image src="/brand/logo.png" alt="" width={40} height={40} className="h-10 w-10 object-contain" />
            PostBridge
          </Link>
          <nav aria-label="Primary" className="hidden gap-7 font-semibold text-[#2B3A60] md:flex">
            <a href="#features" className="hover:text-[#076BD1]">
              Features
            </a>
            <a href="#how" className="hover:text-[#076BD1]">
              How it works
            </a>
          </nav>
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 items-center rounded-full bg-[#076BD1] px-5 text-base font-bold text-white transition hover:bg-[#0558B0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#076BD1]"
          >
            Sign in
          </Link>
        </header>

        {/* Hero */}
        <section className="grid items-center gap-6 pb-14 pt-8 md:grid-cols-[1.1fr_0.9fr] md:gap-10 md:pb-20 md:pt-14">
          <div>
            <h1 className="text-[40px] font-black leading-[1.05] tracking-[-0.035em] md:text-6xl lg:text-7xl">
              Create, publish and understand every post.
            </h1>
            <p className="mt-5 max-w-[520px] text-lg/relaxed text-[#2B3A60]">
              Turn a photo or short video and a quick brief into a ready post. Save it, publish it when you choose, and
              see how it really performs.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/dashboard" className={ctaPrimary}>
                Get started
              </Link>
              <a href="#how" className={ctaSecondary}>
                See how it works
              </a>
            </div>
          </div>
          <Image
            src="/landing/hero-fox.png"
            alt="A friendly blue fox writing in a notebook with a lightbulb idea above"
            width={1428}
            height={928}
            priority
            className="h-auto w-full max-w-[520px] justify-self-center"
          />
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-6 pt-16">
          <h2 className="mb-7 text-[32px] font-black leading-[1.1] tracking-[-0.03em] md:text-[40px]">Features</h2>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {features.map((f) => (
              <article key={f.title} className={`${card} p-7`}>
                <div className="mb-[18px] flex h-[52px] w-[52px] items-center justify-center rounded-2xl bg-[#DCEBFC]">
                  {f.icon}
                </div>
                <h3 className="mb-2 text-[22px] font-extrabold tracking-[-0.02em]">{f.title}</h3>
                <p className="text-base/relaxed text-[#4F5F86]">{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-6 pt-16">
          <h2 className="mb-7 text-[32px] font-black leading-[1.1] tracking-[-0.03em] md:text-[40px]">How it works</h2>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <article key={s.title} className={`${card} p-7`}>
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-[#076BD1] font-extrabold text-white">
                  {i + 1}
                </div>
                <h3 className="mb-2 text-[22px] font-extrabold tracking-[-0.02em]">{s.title}</h3>
                <p className="text-base/relaxed text-[#4F5F86]">{s.text}</p>
              </article>
            ))}
            <div className="flex flex-col items-start gap-4 rounded-[28px] border border-[#D3DEF3] bg-[#EFF1FB] p-7 md:col-span-2 lg:col-span-4 lg:flex-row lg:items-center lg:gap-8">
              <div className="flex flex-1 flex-col gap-4">
                <h3 className="text-2xl font-black tracking-[-0.025em]">Your content, your control</h3>
                <p className="text-[17px] leading-relaxed text-[#2B3A60]">
                  You decide what is created, what is saved and what is published. Drafts stay private until you publish
                  them.
                </p>
              </div>
              <Image
                src="/landing/fox-question.png"
                alt="A curious blue fox looking at an open box with question marks"
                width={1532}
                height={1258}
                className="h-auto w-full max-w-[300px] self-center lg:max-w-[260px]"
              />
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section
          className={`${card} mt-16 grid items-center gap-4 px-7 py-8 md:grid-cols-[1fr_auto] md:px-12 md:py-10`}
        >
          <div className="flex flex-col items-start gap-5">
            <h2 className="text-[32px] font-black leading-[1.1] tracking-[-0.03em] md:text-[40px]">
              Ready for your next post?
            </h2>
            <Link href="/dashboard" className={ctaPrimary}>
              Get started
            </Link>
          </div>
          <Image
            src="/landing/fox-bulb.png"
            alt="A blue fox with a glowing lightbulb on its tail"
            width={1589}
            height={1526}
            className="h-auto w-full max-w-[240px] justify-self-center md:max-w-[220px]"
          />
        </section>

        {/* Footer */}
        <footer className="flex flex-col gap-3 py-10 text-[15px] font-medium text-[#4F5F86] md:flex-row md:items-center md:justify-between">
          <span>© {year} PostBridge</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-3">
            <div className="inline-flex items-center gap-2 whitespace-nowrap">
              <Link href="/privacy" className="hover:text-[#076BD1]">
                Privacy
              </Link>
              <span aria-hidden="true">·</span>
              <Link href="/terms" className="hover:text-[#076BD1]">
                Terms
              </Link>
              <span aria-hidden="true">·</span>
              <Link href="/restrictions" className="hover:text-[#076BD1]">
                Restrictions
              </Link>
            </div>
            <Link href="/data-deletion" className="hover:text-[#076BD1]">
              Data Deletion Instructions
            </Link>
            <Link href="/dashboard" className="hover:text-[#076BD1]">
              Sign in
            </Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
