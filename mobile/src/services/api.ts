import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import type { AccountDeletionResult } from "../../../shared/legal";
import { API_BASE_URL } from "../config/environment";
import {
  AccountContext,
  AccountInsightsData,
  AIProcessingConsent,
  InstagramConnection,
  InstagramMedia,
  MediaMimeType,
  PublicationResult,
  SocialPlatform,
  TikTokConnection,
  TikTokMedia,
  TikTokTrackedList,
  TikTokTrackedPost,
  TrackedPost,
  TrackedPostListResponse,
} from "../types";

WebBrowser.maybeCompleteAuthSession();
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function request<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}`, ...init?.headers },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.detail ?? payload;
    throw new ApiError(
      detail.code ?? "request_failed",
      detail.message ?? "PostBridge could not complete the request.",
      response.status,
    );
  }
  return payload as T;
}
export const getConnection = (token: string) => request<InstagramConnection>("/api/instagram/connection", token);
export const getTrackedPosts = (token: string): Promise<TrackedPostListResponse> =>
  request<TrackedPostListResponse>("/tracked-posts", token);
export const getTrackedPost = (token: string, id: string): Promise<TrackedPost> =>
  request<TrackedPost>(`/tracked-posts/${encodeURIComponent(id)}`, token);
export const getInstagramMedia = (token: string) =>
  request<{ status: string; items: InstagramMedia[] }>("/api/instagram/media", token);
export const getTikTokConnection = (token: string) => request<TikTokConnection>("/api/tiktok/connection", token);
export const getTikTokMedia = (token: string) => request<{ items: TikTokMedia[] }>("/api/tiktok/media", token);
export const getTikTokTrackedPosts = (token: string) =>
  request<TikTokTrackedList>("/api/tiktok/tracked", token);
export const getTikTokTrackedPost = (token: string, id: string) =>
  request<TikTokTrackedPost>(`/api/tiktok/tracked/${encodeURIComponent(id)}`, token);
export const trackTikTokPost = (token: string, videoId: string) =>
  request<TikTokTrackedPost>("/api/tiktok/tracked", token, {
    method: "POST",
    body: JSON.stringify({ video_id: videoId }),
  });
export const refreshTikTokTrackedPost = (token: string, id: string) =>
  request<TikTokTrackedPost>(`/api/tiktok/tracked/${encodeURIComponent(id)}/refresh`, token, { method: "POST" });
export const disconnectTikTok = (token: string) =>
  request<{ disconnected: boolean }>("/api/tiktok/connection", token, { method: "DELETE" });
export const deleteTikTokTrackedPost = (token: string, id: string) =>
  request<{ stopped: boolean }>(`/api/tiktok/tracked/${encodeURIComponent(id)}`, token, { method: "DELETE" });
export const trackPost = (token: string, mediaId: string) =>
  request<{ id: string }>("/tracked-posts", token, { method: "POST", body: JSON.stringify({ media_id: mediaId }) });
export const deleteTrackedPost = (token: string, id: string) =>
  request<{ stopped: boolean }>(`/tracked-posts/${encodeURIComponent(id)}`, token, { method: "DELETE" });
export const refreshTrackedPost = (token: string, id: string): Promise<TrackedPost> =>
  request<TrackedPost>(`/tracked-posts/${encodeURIComponent(id)}/refresh`, token, { method: "POST" });
export const getAccountInsights = (token: string) => request<AccountInsightsData>("/insights/account", token);
export const getAccountContext = (token: string) => request<AccountContext>("/auth/account-context", token);
export const updateAccountContext = (token: string, context: AccountContext) =>
  request<AccountContext>("/auth/account-context", token, {
    method: "PATCH",
    body: JSON.stringify(context),
  });
export const getAIProcessingConsent = (token: string) =>
  request<AIProcessingConsent>("/auth/ai-processing-consent", token);
export const grantAIProcessingConsent = (token: string) =>
  request<AIProcessingConsent>("/auth/ai-processing-consent", token, { method: "POST" });
export const revokeAIProcessingConsent = (token: string) =>
  request<AccountDeletionResult>("/auth/ai-processing-consent", token, { method: "DELETE" });
export const publishPost = (
  token: string,
  payload: {
    platforms: SocialPlatform[];
    caption: string;
    hashtags: string;
    media: { mime_type: MediaMimeType; data: string; duration_seconds?: number };
  },
) =>
  request<{ results: PublicationResult[] }>("/publications", token, { method: "POST", body: JSON.stringify(payload) });
export const disconnectInstagram = (token: string) => request("/api/instagram/connection", token, { method: "DELETE" });
export const deleteAccount = (token: string) =>
  request<AccountDeletionResult>("/auth/account", token, { method: "DELETE" });
export async function connectInstagram(token: string): Promise<void> {
  const result = await request<{ authorization_url: string }>("/api/instagram/connect/start", token, {
    method: "POST",
  });
  const authResult = await WebBrowser.openAuthSessionAsync(
    result.authorization_url,
    Linking.createURL("instagram-connected"),
  );
  if (authResult.type !== "success") throw new ApiError("oauth_cancelled", "Instagram connection was cancelled.", 400);
  const parsed = Linking.parse(authResult.url);
  if (parsed.queryParams?.status !== "success")
    throw new ApiError(
      String(parsed.queryParams?.code ?? "oauth_failed"),
      "Instagram could not be connected. Please try again.",
      400,
    );
}
