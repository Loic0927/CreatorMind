import type { MediaMimeType, SocialPlatform } from "../../../shared/api";

export type {
  AccountContext,
  AccountInsightsData,
  AIProcessingConsent,
  AuthIntent,
  AudienceComment,
  AudienceComments,
  CaptionInput,
  CaptionResult,
  ComparisonBasis,
  ConnectionStatus,
  Highlight,
  ImageMimeType,
  InstagramConnection,
  InstagramMedia,
  InsightFields,
  InsightPost,
  InsightSnapshot,
  TikTokTrackedList,
  MediaMimeType,
  MetricKey,
  MetricValue,
  NotComparableReason,
  PerformanceMetrics,
  PerformancePost,
  PostAnalysisView,
  PublicationResult,
  RangeRow,
  Session,
  Snapshot,
  SocialPlatform,
  SummaryStatus,
  TikTokAnalysisRow,
  TikTokConnection,
  TikTokMetricKey,
  TikTokPostAnalysis,
  TikTokTrackedPost,
  TrackedPost,
  TrackedPostListResponse,
} from "../../../shared/api";

export type TikTokMedia = {
  id: string;
  caption: string;
  thumbnail_url?: string;
  permalink?: string;
  published_at?: number | string;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  views?: number | null;
};

export type Draft = {
  information: string;
  goal: string;
  otherGoal: string;
  platform: SocialPlatform;
  platforms: SocialPlatform[];
  hashtagCount: number;
  useAccountContext: boolean;
  caption: string;
  hashtags: string;
  imageUri?: string;
  imageData?: string;
  imageMimeType?: MediaMimeType;
  mediaKind?: "image" | "video";
  mediaDurationSeconds?: number;
  hasResults: boolean;
};

export type AppScreen = "home" | "create" | "analyze" | "insights" | "settings";
