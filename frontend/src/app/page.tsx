import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = {
  title: "PostBridge | Create, publish and track your social posts",
  description:
    "PostBridge turns your media and a short brief into captions, publishes to your connected social accounts, and tracks each post's real results.",
};

const features = [
  {
    title: "Create",
    body: "Upload a photo or short video, add a brief, and get editable captions and hashtags.",
  },
  {
    title: "Draft first",
    body: "Every post is saved as a draft. Nothing goes live until you choose to publish.",
  },
  {
    title: "Publish",
    body: "Pick the connected platforms you want and publish with one explicit action.",
  },
  {
    title: "Track",
    body: "Follow each published post on its own and read an explanation based on its real metrics.",
  },
];

const steps = [
  { title: "Connect", body: "Sign in and link your social account." },
  { title: "Create a draft", body: "Add your media, a brief, and a goal, then edit the generated caption to fit your voice." },
  { title: "Publish", body: "Choose where to post and confirm when you are ready." },
  { title: "Review", body: "Open each post's results to see what worked and what to try next." },
];

const principles = [
  "Publishing always requires your explicit action.",
  "Connected-account access tokens stay on our servers and are encrypted.",
  "AI processing is optional and runs only after you consent.",
  "Analysis uses observed metrics, not an invented viral score.",
];

const primaryButton =
  "inline-flex min-h-14 items-center justify-center rounded-2xl bg-gradient-to-r from-[#4f8cff] to-[#7553ff] px-7 py-4 text-base font-black text-white shadow-[0_12px_30px_rgba(86,105,255,0.25)] transition hover:brightness-105";
const secondaryButton =
  "inline-flex min-h-14 items-center justify-center rounded-2xl border border-line bg-white px-7 py-4 text-base font-black text-primary transition hover:bg-selected";
const card = "rounded-[1.75rem] border border-white/80 bg-white/95 shadow-float";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-canvas-gradient text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3">
          <Image src="/brand/logo.png" alt="PostBridge logo" width={44} height={44} className="h-11 w-11 rounded-xl object-contain" />
          <span className="text-xl font-black tracking-tight">PostBridge</span>
        </Link>
        <nav className="flex items-center gap-2 sm:gap-6">
          <a href="#features" className="hidden text-sm font-bold text-ink-soft hover:text-primary sm:inline">
            Features
          </a>
          <a href="#how-it-works" className="hidden text-sm font-bold text-ink-soft hover:text-primary sm:inline">
            How it works
          </a>
          <Link href="/dashboard" className="rounded-xl bg-white px-4 py-2.5 text-sm font-black text-primary shadow-soft hover:bg-selected">
            Sign in
          </Link>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 sm:px-8 lg:grid-cols-2 lg:pb-24 lg:pt-12">
        <div>
          <p className="text-sm font-black uppercase tracking-[.15em] text-primary-hover">Social content, one workspace</p>
          <h1 className="mt-4 text-4xl font-black leading-tight tracking-tight sm:text-6xl">
            Create, publish and understand every post.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-ink-soft">
            PostBridge turns your photo or short video and a quick brief into captions you can edit. Publish to your
            connected accounts when you are ready, then track each post on its own real results.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/dashboard" className={primaryButton}>
              Get started
            </Link>
            <a href="#how-it-works" className={secondaryButton}>
              See how it works
            </a>
          </div>
        </div>
        <div className="flex justify-center">
          <Image
            src="/landing/hero-fox.png"
            alt="PostBridge fox writing in a notebook with a glowing idea above"
            width={1428}
            height={928}
            priority
            className="h-auto w-full max-w-xl object-contain drop-shadow-[0_18px_30px_rgba(10,30,68,0.12)]"
          />
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <h2 className="text-3xl font-black tracking-tight sm:text-4xl">What PostBridge does</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feature, index) => (
            <article key={feature.title} className={`${card} p-6`}>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-selected text-sm font-black text-selected-ink">
                {index + 1}
              </span>
              <h3 className="mt-5 text-xl font-black">{feature.title}</h3>
              <p className="mt-3 text-sm leading-6 text-ink-soft">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
          <div>
            <h2 className="text-3xl font-black tracking-tight sm:text-4xl">How it works</h2>
            <ol className="mt-8 space-y-4">
              {steps.map((step, index) => (
                <li key={step.title} className={`${card} flex gap-4 p-5`}>
                  <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-primary text-sm font-black text-white">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-black">{step.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-ink-soft">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className={`${card} flex flex-col items-center gap-6 p-8 sm:p-10`}>
            <Image
              src="/landing/fox-question.png"
              alt="PostBridge fox looking at a box with question marks"
              width={1532}
              height={1258}
              className="h-auto w-full max-w-sm object-contain"
            />
            <h3 className="text-center text-2xl font-black">Your content, your control</h3>
            <ul className="w-full space-y-3">
              {principles.map((item) => (
                <li key={item} className="flex gap-3 rounded-2xl bg-subtle p-4 text-sm font-bold leading-6 text-ink-soft">
                  <span aria-hidden="true" className="mt-2 h-2 w-2 flex-none rounded-full bg-sky" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20 pt-8 sm:px-8">
        <div className={`${card} grid items-center gap-8 p-8 sm:p-12 md:grid-cols-[1fr_auto]`}>
          <div>
            <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Ready for your next post?</h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-ink-soft">
              Sign in with your email, connect your account, and start with a draft.
            </p>
            <div className="mt-7">
              <Link href="/dashboard" className={primaryButton}>
                Get started
              </Link>
            </div>
          </div>
          <Image
            src="/landing/fox-bulb.png"
            alt="PostBridge fox holding a glowing light bulb"
            width={1589}
            height={1526}
            className="mx-auto h-44 w-44 object-contain sm:h-56 sm:w-56"
          />
        </div>
      </section>

      <footer className="border-t border-line/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm font-bold text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>© {new Date().getFullYear()} PostBridge</span>
          <nav className="flex gap-6">
            <Link href="/privacy" className="hover:text-primary">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-primary">
              Terms
            </Link>
            <Link href="/dashboard" className="hover:text-primary">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </main>
  );
}
