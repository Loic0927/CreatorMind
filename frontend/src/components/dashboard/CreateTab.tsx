"use client";

import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  CaptionMedia,
  PublicationResult,
  PublishingCapability,
  Session,
  SocialPlatform,
  caption,
  getAIProcessingConsent,
  getPublishingCapabilities,
  grantAIProcessingConsent,
  publishPost,
} from "@/lib/postbridge";
import { AiConsentDialog } from "@/components/dashboard/AiConsentDialog";
import { errorMessage } from "@/lib/format";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { ErrorBanner, Panel } from "@/components/dashboard/ui";
import { UnifiedSelect } from "@/components/ui/UnifiedSelect";

const goals = [
  "Grow engagement",
  "Educate",
  "Build trust",
  "Increase brand awareness",
  "Share an announcement",
  "Other",
];
const platforms: SocialPlatform[] = ["Instagram", "Twitter", "Facebook", "Threads", "YouTube"];
const asOptions = (values: string[]) => values.map((value) => ({ value, label: value }));
const hashtagOptions = asOptions(Array.from({ length: 11 }, (_, count) => String(count)));
const allowedTypes = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"];
const maxMediaBytes = 7 * 1024 * 1024;
const textareaClass = "w-full rounded-2xl bg-field p-4 outline-none focus:ring-2 focus:ring-primary/30";
type SelectedMedia = CaptionMedia & { name: string; preview: string; kind: "image" | "video" };
type GeneratedPost = { caption: string; hashtags: string; media: SelectedMedia | null; platforms: SocialPlatform[] };
type ImageMimeType = "image/jpeg" | "image/png" | "image/webp";

function publishedPostUrl(publication: PublicationResult | null) {
  if (publication?.status !== "published" || !publication.permalink) return null;
  try {
    const url = new URL(publication.permalink);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new Error("Could not read this file."));
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : fail());
    reader.onerror = fail;
    reader.readAsDataURL(file);
  });
}

function readVideoDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(video.duration)) resolve(video.duration);
      else reject(new Error("Could not read the video duration."));
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read this video."));
    };
    video.src = url;
  });
}

function MediaPreview({ media, label, className }: { media: SelectedMedia; label: string; className: string }) {
  return media.kind === "image" ? (
    <img src={media.preview} alt={label} className={className} />
  ) : (
    <video src={media.preview} aria-label={label} controls playsInline preload="metadata" className={className} />
  );
}

export function CreateTab({ session }: { session: Session }) {
  const [information, setInformation] = useState("");
  const [goal, setGoal] = useState(goals[0]);
  const [customGoal, setCustomGoal] = useState("");
  const [selected, setSelected] = useState<SocialPlatform[]>(["Instagram"]);
  const [useContext, setUseContext] = useState(true);
  const [hashtagCount, setHashtagCount] = useState(5);
  const [media, setMedia] = useState<SelectedMedia | null>(null);
  const [result, setResult] = useState<GeneratedPost | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [editingCopy, setEditingCopy] = useState(false);
  const [readingMedia, setReadingMedia] = useState(false);
  const [capabilities, setCapabilities] = useState<PublishingCapability[]>([]);
  const [sharing, setSharing] = useState<SocialPlatform | null>(null);
  const [publication, setPublication] = useState<PublicationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState("");
  const createRef = useRef<HTMLElement>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const postLinkRef = useRef<HTMLAnchorElement>(null);
  const effectiveGoal = goal === "Other" ? customGoal.trim() : goal;
  const permalink = publishedPostUrl(publication);
  const preview = showPreview ? result : null;

  useEffect(() => {
    getPublishingCapabilities(session)
      .then(({ items }) => setCapabilities(items))
      .catch(() => setCapabilities([]));
  }, [session]);

  useEffect(() => {
    if (busy || !showPreview) return;
    const frame = window.requestAnimationFrame(() => {
      previewHeadingRef.current?.focus({ preventScroll: true });
      createRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [busy, showPreview]);

  useEffect(() => {
    if (permalink) postLinkRef.current?.click();
  }, [permalink]);

  const chooseMedia = async (file?: File) => {
    if (!file || busy || readingMedia) return;
    setError("");
    if (!allowedTypes.includes(file.type)) return setError("Choose a JPG, PNG, WebP, MP4, WebM or MOV file.");
    if (file.size > maxMediaBytes) return setError("Choose a file smaller than 7 MB.");
    setReadingMedia(true);
    try {
      const kind = file.type.startsWith("video/") ? "video" : "image";
      const duration = kind === "video" ? await readVideoDuration(file) : undefined;
      if (duration != null && duration > 60.05) return setError("Choose a video that is one minute or shorter.");
      const mediaPreview = await readDataUrl(file);
      const data = mediaPreview.split(",", 2)[1];
      if (!data) return setError("Could not read this file.");
      setMedia({
        name: file.name,
        preview: mediaPreview,
        kind,
        data,
        mime_type: file.type as CaptionMedia["mime_type"],
        duration_seconds: duration,
      });
    } catch (reason) {
      setError(errorMessage(reason, "Could not read this file."));
    } finally {
      setReadingMedia(false);
    }
  };

  const generate = async (consentGranted = false) => {
    if (busy || readingMedia) return;
    setBusy(true);
    setError("");
    try {
      if (!consentGranted && !(await getAIProcessingConsent(session)).ai_processing_consented) {
        setConsentDialogOpen(true);
        return;
      }
      const generated = await caption(session, {
        information,
        goal: effectiveGoal,
        platform: selected[0] ?? "Instagram",
        platforms: selected,
        use_account_context: useContext,
        hashtag_count: hashtagCount,
        media: media
          ? { mime_type: media.mime_type, data: media.data, duration_seconds: media.duration_seconds }
          : undefined,
      });
      setResult({ ...generated, media, platforms: selected });
      setPublication(null);
      setEditingCopy(false);
      setShowPreview(true);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "consent_required") {
        setConsentDialogOpen(true);
        return;
      }
      setError(errorMessage(reason, "Generation failed."));
    } finally {
      setBusy(false);
    }
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    setError("");
    try {
      await grantAIProcessingConsent(session);
      setConsentDialogOpen(false);
      await generate(true);
    } catch (reason) {
      setError(errorMessage(reason, "Could not save AI processing consent."));
    } finally {
      setSavingConsent(false);
    }
  };

  const share = async (platform: SocialPlatform) => {
    const postMedia = preview?.media;
    if (sharing || busy || !preview || !postMedia || postMedia.kind !== "image" || shareBlocker(platform)) return;
    setSharing(platform);
    setError("");
    setPublication(null);
    try {
      const response = await publishPost(session, {
        platforms: [platform],
        caption: preview.caption,
        hashtags: preview.hashtags,
        image: { mime_type: postMedia.mime_type as ImageMimeType, data: postMedia.data },
      });
      const outcome = response.results.find((item) => item.platform === platform);
      if (outcome) {
        setPublication(outcome);
      } else {
        setError(`${platform} did not return a publication result.`);
      }
    } catch (reason) {
      setError(errorMessage(reason, `Could not share to ${platform}.`));
    } finally {
      setSharing(null);
    }
  };

  const shareBlocker = (platform: SocialPlatform) => {
    const capability = capabilities.find((item) => item.platform === platform);
    if (preview?.media?.kind === "video") return "Direct sharing currently supports image posts.";
    if (!preview?.media) return "Add an image before sharing.";
    if (!capability?.available) return capability?.reason || `${platform} publishing is not connected yet.`;
    return null;
  };

  const editInputs = () => {
    setError("");
    setEditingCopy(false);
    setShowPreview(false);
    window.requestAnimationFrame(() => {
      createRef.current?.focus({ preventScroll: true });
      createRef.current?.scrollIntoView({ block: "start" });
    });
  };

  return (
    <section
      ref={createRef}
      aria-label="Create"
      tabIndex={-1}
      className="mx-auto w-full max-w-4xl scroll-mt-20 focus:outline-none lg:w-4/5 lg:max-w-[44.8rem] lg:scroll-mt-7"
    >
      <ErrorBanner message={error} />
      {preview ? (
        <Panel>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h1 ref={previewHeadingRef} tabIndex={-1} className="text-xl font-black focus:outline-none">
              Post preview
            </h1>
            <button
              type="button"
              onClick={editInputs}
              disabled={Boolean(sharing)}
              className="min-h-10 text-sm font-bold text-primary-hover disabled:opacity-50"
            >
              Edit inputs
            </button>
          </div>
          {preview.media && (
            <div className="overflow-hidden rounded-2xl bg-field">
              <MediaPreview
                media={preview.media}
                label={preview.media.kind === "video" ? "Post preview video" : "Post preview image"}
                className="mx-auto block max-h-[65vh] max-w-full object-contain"
              />
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 className="text-base font-black">Caption</h2>
            <button
              type="button"
              onClick={() => setEditingCopy(!editingCopy)}
              disabled={Boolean(sharing)}
              className="min-h-10 text-sm font-bold text-primary-hover disabled:opacity-50"
            >
              {editingCopy ? "Done editing" : "Edit caption & hashtags"}
            </button>
          </div>
          {editingCopy ? (
            <div className="space-y-3">
              <textarea
                aria-label="Caption"
                className={`min-h-36 ${textareaClass}`}
                value={preview.caption}
                disabled={Boolean(sharing)}
                onChange={(event) => setResult({ ...preview, caption: event.target.value })}
              />
              <label className="block text-sm font-bold">
                Hashtags
                <textarea
                  className={`mt-2 min-h-24 font-normal text-primary-hover ${textareaClass}`}
                  value={preview.hashtags}
                  disabled={Boolean(sharing)}
                  onChange={(event) => setResult({ ...preview, hashtags: event.target.value })}
                />
              </label>
            </div>
          ) : (
            <div className="space-y-2 text-sm/6 sm:text-base/7">
              <p className="whitespace-pre-wrap break-words">{preview.caption}</p>
              {preview.hashtags && (
                <p className="whitespace-pre-wrap break-words text-primary-hover">{preview.hashtags}</p>
              )}
            </div>
          )}
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {preview.platforms.map((platform) => {
              const blocker = shareBlocker(platform);
              return (
                <button
                  key={platform}
                  type="button"
                  disabled={Boolean(blocker) || Boolean(sharing)}
                  title={blocker ?? undefined}
                  onClick={() => void share(platform)}
                  className="min-h-12 rounded-2xl bg-primary px-4 py-3 text-sm font-black text-white hover:bg-primary-hover disabled:bg-selected disabled:text-muted"
                >
                  {sharing === platform ? "Sharing…" : `Share to ${platform}`}
                </button>
              );
            })}
          </div>
          {publication ? (
            <div role="status" className="mt-3 space-y-2 text-sm font-semibold">
              <p
                className={
                  publication.status === "published"
                    ? "text-green-700"
                    : publication.status === "publishing"
                      ? "text-ink"
                      : "text-danger"
                }
              >
                {publication.message}
              </p>
              {permalink ? (
                <a
                  ref={postLinkRef}
                  href={permalink}
                  rel="noreferrer"
                  className="inline-block font-bold text-primary-hover underline"
                >
                  View post on {publication.platform}
                </a>
              ) : null}
            </div>
          ) : null}
        </Panel>
      ) : (
        <Panel>
          <UnifiedSelect
            label="Social platforms"
            options={asOptions(platforms)}
            values={selected}
            onValuesChange={(next) => setSelected(next as SocialPlatform[])}
            multiple
            placeholder="Choose platforms"
          />

          <label className="mt-5 block text-sm font-bold">Content</label>
          <label className="mt-2 grid min-h-44 cursor-pointer place-items-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-field p-4 text-center text-sm font-bold text-selected-ink focus-within:ring-2 focus-within:ring-primary/30 lg:min-h-52">
            {media ? (
              <MediaPreview
                media={media}
                label="Selected content"
                className="max-h-72 w-full rounded-xl object-contain"
              />
            ) : (
              <div>
                <p>Choose an image or short video</p>
                <p className="mt-2 text-xs font-normal text-muted">
                  JPG, PNG, WebP, MP4, WebM or MOV · video up to 1 minute · maximum 7 MB
                </p>
              </div>
            )}
            <input
              type="file"
              accept={allowedTypes.join(",")}
              className="sr-only"
              aria-label="Choose an image or short video"
              disabled={busy || readingMedia}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void chooseMedia(file);
              }}
            />
          </label>
          {media ? (
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
              <span className="truncate">
                {media.name}
                {media.duration_seconds != null ? ` · ${Math.ceil(media.duration_seconds)}s` : ""}
              </span>
              <button
                type="button"
                onClick={() => setMedia(null)}
                disabled={busy || readingMedia}
                className="shrink-0 font-bold text-primary-hover disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          ) : null}

          <label className="mt-5 block text-sm font-bold">Information</label>
          <textarea
            value={information}
            onChange={(event) => setInformation(event.target.value)}
            className="mt-2 min-h-40 w-full rounded-2xl border border-line bg-field p-4 outline-none focus:ring-2 focus:ring-primary/30"
            placeholder="Tell me about your post so we can generate content that fits it better."
          />
          <div className="mt-4">
            <UnifiedSelect
              label="Hashtag count"
              options={hashtagOptions}
              value={String(hashtagCount)}
              onChange={(next) => setHashtagCount(Number(next))}
            />
          </div>
          <div className="mt-5">
            <UnifiedSelect
              label="Goal"
              options={asOptions(goals)}
              value={goal}
              onChange={setGoal}
              otherOptionValue="Other"
              otherValue={customGoal}
              onOtherValueChange={setCustomGoal}
              otherPlaceholder="Write your goal"
            />
          </div>
          <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-2xl bg-subtle px-4 py-3 text-sm font-bold">
            <input
              type="checkbox"
              checked={useContext}
              onChange={(event) => setUseContext(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Use account context
          </label>
          <button
            disabled={busy || readingMedia || (!information.trim() && !media) || !effectiveGoal || !selected.length}
            onClick={() => void generate()}
            className="mt-5 w-full rounded-2xl bg-primary py-4 font-black text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create caption"}
          </button>
          {result && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setShowPreview(true);
              }}
              disabled={busy || readingMedia}
              className="mt-2 min-h-10 w-full text-sm font-bold text-primary-hover disabled:opacity-50"
            >
              View last preview
            </button>
          )}
        </Panel>
      )}
      {busy || sharing ? <LoadingState label={sharing ? `Publishing to ${sharing}` : "Creating your post"} /> : null}
      <AiConsentDialog
        open={consentDialogOpen}
        busy={savingConsent}
        onAccept={acceptConsent}
        onNotNow={() => setConsentDialogOpen(false)}
      />
    </section>
  );
}
