"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Connection,
  Session,
  TrackedPost,
  deleteTrackedPost,
  deleteTikTokTrackedPost,
  getConnection,
  getInstagramMedia,
  getTikTokConnection,
  getTikTokMedia,
  getTikTokTrackedPosts,
  getTrackedPosts,
  TikTokTrackedPost,
  trackTikTokPost,
  trackInstagramPost,
} from "@/lib/postbridge";
import { errorMessage } from "@/lib/format";
import { ErrorBanner, PageTitle, Panel } from "@/components/dashboard/ui";

type InstagramMediaItem = {
  id: string;
  instagram_media_id?: string;
  caption: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string | null;
  published_at?: string;
};
type SelectionPlatform = "Instagram" | "TikTok";
type TikTokMediaItem = {
  id: string;
  caption: string;
  thumbnail_url?: string;
  permalink?: string;
  published_at?: number | string;
};

const byNewestFirst = <T,>(items: T[]) =>
  [...items].sort(
    (left, right) =>
      new Date((right as { published_at?: string }).published_at ?? 0).getTime() -
      new Date((left as { published_at?: string }).published_at ?? 0).getTime(),
  );
const tikTokPublishedAt = (value: number | string | undefined) => {
  if (typeof value === "number") return value * 1000;
  return value ? new Date(value).getTime() : 0;
};

export function HomeTab({
  session,
  onConnect,
}: {
  session: Session;
  onConnect: (platform: SelectionPlatform) => Promise<void>;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [tikTokConnected, setTikTokConnected] = useState<boolean | null>(null);
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [media, setMedia] = useState<InstagramMediaItem[]>([]);
  const [tikTokMedia, setTikTokMedia] = useState<TikTokMediaItem[]>([]);
  const [tikTokPosts, setTikTokPosts] = useState<TikTokTrackedPost[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [selectionPlatform, setSelectionPlatform] = useState<SelectionPlatform>("Instagram");
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState("");
  const [loadingTikTokMedia, setLoadingTikTokMedia] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const carousel = useRef<HTMLDivElement>(null);

  const orderedPosts = useMemo(
    () =>
      [...posts].sort(
        (left, right) => new Date(right.media.published_at).getTime() - new Date(left.media.published_at).getTime(),
      ),
    [posts],
  );
  const availableInstagramMedia = useMemo(() => {
    const trackedIds = new Set<string>();
    const trackedPermalinks = new Set<string>();
    posts.forEach((post) => {
      trackedIds.add(post.media.id);
      if (post.media.instagram_media_id) trackedIds.add(post.media.instagram_media_id);
      if (post.media.permalink) trackedPermalinks.add(post.media.permalink);
    });
    return media.filter(
      (item) =>
        !trackedIds.has(item.id) &&
        (!item.instagram_media_id || !trackedIds.has(item.instagram_media_id)) &&
        (!item.permalink || !trackedPermalinks.has(item.permalink)),
    );
  }, [media, posts]);
  const availableTikTokMedia = useMemo(() => {
    const trackedIds = new Set(tikTokPosts.map((post) => post.video_id));
    return tikTokMedia.filter((item) => !trackedIds.has(item.id));
  }, [tikTokMedia, tikTokPosts]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextConnection, tracked, nextTikTokConnection, trackedTikTok] = await Promise.all([
        getConnection(session),
        getTrackedPosts(session),
        getTikTokConnection(session).catch(() => null),
        getTikTokTrackedPosts(session).catch(() => ({ items: [] })),
      ]);
      setConnection(nextConnection);
      setTikTokConnected(nextTikTokConnection?.connected ?? null);
      setPosts(tracked.items);
      setTikTokPosts(trackedTikTok.items);
    } catch (reason) {
      setError(errorMessage(reason, "Could not load posts."));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  const attempt = async (fallback: string, action: () => Promise<void>) => {
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason, fallback));
    }
  };

  const connectPlatform = (platform: SelectionPlatform) =>
    attempt(`Could not connect ${platform}.`, () => onConnect(platform));

  const openPostPicker = () => {
    if (!connection?.connected) {
      setChoosing(true);
      selectPlatform("TikTok");
      return;
    }
    setSelectionPlatform("Instagram");
    void attempt("Could not load Instagram posts.", async () => {
      const { items } = await getInstagramMedia(session);
      setMedia(byNewestFirst(items));
      setChoosing(true);
    });
  };

  const addPost = async (mediaId: string) => {
    setAddingId(mediaId);
    await attempt("Could not add this Instagram post.", async () => {
      await trackInstagramPost(session, mediaId);
      setChoosing(false);
      await load();
    });
    setAddingId("");
  };

  const addTikTokPost = async (videoId: string) => {
    setAddingId(videoId);
    await attempt("Could not add this TikTok post.", async () => {
      await trackTikTokPost(session, videoId);
      setChoosing(false);
      await load();
    });
    setAddingId("");
  };

  const loadTikTokMedia = () =>
    attempt("Could not load TikTok posts. Reconnect TikTok with the video.list permission and try again.", async () => {
      setLoadingTikTokMedia(true);
      try {
        const { items } = await getTikTokMedia(session);
        setTikTokMedia(
          items.sort((left, right) => tikTokPublishedAt(right.published_at) - tikTokPublishedAt(left.published_at)),
        );
      } finally {
        setLoadingTikTokMedia(false);
      }
    });

  const selectPlatform = (platform: SelectionPlatform) => {
    setSelectionPlatform(platform);
    if (platform === "TikTok" && !tikTokMedia.length && !loadingTikTokMedia) void loadTikTokMedia();
  };

  const removePost = async (post: TrackedPost) => {
    if (!window.confirm("Remove this post from your tracked posts?")) return;
    setDeletingId(post.tracking.id);
    await attempt("Could not remove this post.", async () => {
      await deleteTrackedPost(session, post.tracking.id);
      setPosts((current) => current.filter((item) => item.tracking.id !== post.tracking.id));
    });
    setDeletingId("");
  };

  const removeTikTokPost = async (post: TikTokTrackedPost) => {
    if (!window.confirm("Remove this post from your tracked posts?")) return;
    setDeletingId(post.id);
    await attempt("Could not remove this post.", async () => {
      await deleteTikTokTrackedPost(session, post.id);
      setTikTokPosts((current) => current.filter((item) => item.id !== post.id));
    });
    setDeletingId("");
  };

  const scrollCarousel = (direction: number) =>
    carousel.current?.scrollBy({ left: direction * 320, behavior: "smooth" });

  return (
    <section className="mx-auto w-full lg:w-4/5">
      <div className="mb-5 flex items-center justify-between gap-3 md:mb-7">
        <PageTitle>Tracked posts</PageTitle>
        {connection?.connected || tikTokConnected ? (
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {connection?.connected &&
            connection.comment_ingestion?.enabled &&
            !connection.comment_ingestion.permission_granted ? (
              <button
                onClick={() => void connectPlatform("Instagram")}
                className="rounded-xl bg-selected px-3 py-2 text-xs font-bold text-selected-ink hover:bg-line-strong sm:px-4 sm:py-3 sm:text-sm"
              >
                Reauthorize Instagram
              </button>
            ) : null}
            <button
              onClick={openPostPicker}
              className="shrink-0 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary-hover sm:px-5 sm:py-3 sm:text-base"
            >
              Add a post
            </button>
          </div>
        ) : null}
      </div>
      <ErrorBanner message={error} />

      {choosing ? (
        <Panel>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-black">Add a post</h2>
            <button onClick={() => setChoosing(false)} className="text-sm font-bold text-primary-hover">
              Close
            </button>
          </div>
          <div className="mb-4 flex border-b border-line" role="tablist" aria-label="Post platform">
            {(["Instagram", "TikTok"] as const).map((platform) => (
              <button
                key={platform}
                type="button"
                role="tab"
                aria-selected={selectionPlatform === platform}
                disabled={platform === "Instagram" ? !connection?.connected : !tikTokConnected}
                onClick={() => selectPlatform(platform)}
                className={`relative min-h-11 px-4 text-sm font-black disabled:opacity-50 ${selectionPlatform === platform ? "text-primary" : "text-muted hover:text-ink"}`}
              >
                {platform}
                {selectionPlatform === platform ? (
                  <span aria-hidden className="absolute inset-x-4 bottom-0 h-0.5 bg-primary" />
                ) : null}
              </button>
            ))}
          </div>
          {selectionPlatform === "Instagram" ? (
            availableInstagramMedia.length ? (
              <div className="relative">
                <div
                  ref={carousel}
                  className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 pr-2 [scrollbar-width:thin]"
                >
                  {availableInstagramMedia.map((item) => (
                    <button
                      key={item.id}
                      disabled={Boolean(addingId)}
                      onClick={() => void addPost(item.id)}
                      className="w-32 shrink-0 snap-start overflow-hidden rounded-2xl bg-selected text-left disabled:opacity-60 sm:w-40"
                    >
                      {item.thumbnail_url || item.media_url ? (
                        <img
                          alt=""
                          src={item.thumbnail_url || item.media_url}
                          className="aspect-square w-full object-cover"
                        />
                      ) : (
                        <div className="aspect-square" />
                      )}
                      <p className="line-clamp-2 min-h-12 p-2 text-xs font-bold">
                        {addingId === item.id ? "Adding…" : item.caption || "Instagram post"}
                      </p>
                    </button>
                  ))}
                </div>
                {availableInstagramMedia.length > 2 ? (
                  <div className="mt-1 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => scrollCarousel(-1)}
                      aria-label="Previous Instagram posts"
                      className="rounded-lg bg-selected px-3 py-1 font-black text-selected-ink"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollCarousel(1)}
                      aria-label="Next Instagram posts"
                      className="rounded-lg bg-selected px-3 py-1 font-black text-selected-ink"
                    >
                      ›
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="py-8 text-center text-sm font-bold text-muted">All Instagram posts are already tracked.</p>
            )
          ) : loadingTikTokMedia ? (
            <p className="py-8 text-center text-sm font-bold text-muted">Loading TikTok posts…</p>
          ) : availableTikTokMedia.length ? (
            <div className="relative">
              <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 pr-2 [scrollbar-width:thin]">
                {availableTikTokMedia.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(addingId)}
                    onClick={() => void addTikTokPost(item.id)}
                    className="w-32 shrink-0 snap-start overflow-hidden rounded-2xl bg-selected text-left disabled:opacity-60 sm:w-40"
                  >
                    {item.thumbnail_url ? (
                      <img alt="" src={item.thumbnail_url} className="aspect-square w-full object-cover" />
                    ) : (
                      <div className="aspect-square bg-line-strong" />
                    )}
                    <p className="line-clamp-2 min-h-12 p-2 text-xs font-bold">
                      {addingId === item.id ? "Adding…" : item.caption || "TikTok post"}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-sm font-bold text-muted">No public TikTok posts were found.</p>
          )}
        </Panel>
      ) : null}

      {loading ? (
        <Panel>Loading your account…</Panel>
      ) : (
        <div className="space-y-8">
          {connection?.connected ? (
            <PlatformPostSection
              platform="Instagram"
              posts={orderedPosts}
              deletingId={deletingId}
              onRemove={removePost}
            />
          ) : (
            <ConnectPlatformSection platform="Instagram" onConnect={connectPlatform} />
          )}
          {tikTokConnected ? (
            <TikTokPostSection posts={tikTokPosts} deletingId={deletingId} onRemove={removeTikTokPost} />
          ) : tikTokConnected === false ? (
            <ConnectPlatformSection platform="TikTok" onConnect={connectPlatform} />
          ) : null}
        </div>
      )}
    </section>
  );
}

function ConnectPlatformSection({
  platform,
  onConnect,
}: {
  platform: SelectionPlatform;
  onConnect: (platform: SelectionPlatform) => Promise<void>;
}) {
  const name = platform.toLowerCase();
  const headingId = `${name}-posts`;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-3 text-lg font-black">
        {platform}
      </h2>
      <a
        href={`/dashboard?tab=settings#${name}-connection`}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          void onConnect(platform);
        }}
        className="text-sm font-bold text-primary-hover underline underline-offset-2 hover:text-primary"
      >
        Connect {platform}
      </a>
    </section>
  );
}

function TikTokPostSection({
  posts,
  deletingId,
  onRemove,
}: {
  posts: TikTokTrackedPost[];
  deletingId: string;
  onRemove: (post: TikTokTrackedPost) => Promise<void>;
}) {
  return (
    <section aria-labelledby="tiktok-posts">
      <h2 id="tiktok-posts" className="mb-3 text-lg font-black">
        TikTok
      </h2>
      {posts.length ? (
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {posts.map((post) => (
            <div key={post.id} className="group relative aspect-square overflow-hidden bg-selected">
              {post.permalink ? (
                <a
                  href={post.permalink}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open TikTok post"
                  className="block h-full w-full text-left"
                >
                  {post.thumbnail_url ? (
                    <img
                      alt={post.caption || "TikTok post"}
                      src={post.thumbnail_url}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full bg-line-strong" />
                  )}
                </a>
              ) : (
                <div className="h-full w-full">
                  {post.thumbnail_url ? (
                    <img
                      alt={post.caption || "TikTok post"}
                      src={post.thumbnail_url}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full bg-line-strong" />
                  )}
                </div>
              )}
              <button
                type="button"
                aria-label="Remove tracked TikTok post"
                disabled={Boolean(deletingId)}
                onClick={() => void onRemove(post)}
                className="absolute right-1.5 top-1.5 z-10 grid h-7 w-7 place-items-center rounded-full bg-surface/95 text-lg/none font-bold text-primary-hover opacity-0 shadow-float transition-opacity focus:opacity-100 group-hover:opacity-100 disabled:opacity-50"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <Panel>
          <p className="text-sm font-bold text-muted">No tracked TikTok posts yet.</p>
        </Panel>
      )}
    </section>
  );
}

function PlatformPostSection({
  platform,
  posts,
  deletingId,
  onRemove,
}: {
  platform: SelectionPlatform;
  posts: TrackedPost[];
  deletingId: string;
  onRemove: (post: TrackedPost) => Promise<void>;
}) {
  return (
    <section aria-labelledby={`${platform.toLowerCase()}-posts`}>
      <h2 id={`${platform.toLowerCase()}-posts`} className="mb-3 text-lg font-black">
        {platform}
      </h2>
      {posts.length ? (
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {posts.map((post) => {
            const image = post.media.thumbnail_url || post.media.media_url;
            return (
              <div key={post.tracking.id} className="group relative aspect-square overflow-hidden bg-selected">
                {post.media.permalink ? (
                  <a
                    href={post.media.permalink}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${platform} post`}
                    className="block h-full w-full text-left"
                  >
                    {image ? (
                      <img
                        alt={post.media.caption || `${platform} post`}
                        src={image}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-line-strong" />
                    )}
                  </a>
                ) : (
                  <div className="h-full w-full">
                    {image ? (
                      <img
                        alt={post.media.caption || `${platform} post`}
                        src={image}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-line-strong" />
                    )}
                  </div>
                )}
                <button
                  type="button"
                  aria-label="Remove tracked post"
                  disabled={Boolean(deletingId)}
                  onClick={() => void onRemove(post)}
                  className="absolute right-1.5 top-1.5 z-10 grid h-7 w-7 place-items-center rounded-full bg-surface/95 text-lg/none font-bold text-primary-hover opacity-0 shadow-float transition-opacity focus:opacity-100 group-hover:opacity-100 disabled:opacity-50"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <Panel>
          <p className="text-sm font-bold text-muted">
            {platform === "TikTok" ? "No tracked TikTok posts yet." : "No tracked Instagram posts yet."}
          </p>
        </Panel>
      )}
    </section>
  );
}
