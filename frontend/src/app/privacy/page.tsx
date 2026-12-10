import { LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Privacy Policy | Post Bridge" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <LegalSection title="Who operates Post Bridge">
        <p>Post Bridge is operated by WANG, WEI, a sole trader trading as Post Bridge in South Brisbane QLD 4101, Australia. Contact: <a className="underline" href="mailto:0927bob@gmail.com">0927bob@gmail.com</a>.</p>
      </LegalSection>
      <LegalSection title="Information we collect and why">
        <p>We collect only the information we need to run and secure Post Bridge and provide the features you use. We use your email address to send verification codes and manage your account. We record your 16+ declaration, not your date of birth, and the versions of the Privacy Policy and Terms of Service you accepted and when. We also record your agreement to the AI processing notice. We use your creator settings, drafts, captions, hashtags and submitted media to provide the features you use.</p>
        {/* Recheck third-party analytics and error tracking before the formal TikTok audit. */}
        <p>Basic logs and device or browser information help us operate the service, diagnose errors and prevent abuse. The website stores your sign-in session in browser storage, and the mobile app uses device secure storage. We do not currently use third-party analytics or error-tracking services.</p>
      </LegalSection>
      <LegalSection title="Connected platforms">
        <p>Connections use only the platform’s own sign-in and authorisation flow (OAuth). We receive access tokens for the permissions you grant and do not ask for or collect your social-media passwords. You can revoke Post Bridge’s access in the connected platform’s settings.</p>
        <p>When you connect Instagram, we receive account and post details, permissions and available performance data. We use these to show posts, track performance, provide analysis and publish to Instagram when you request it. We process Instagram comment text only where comment analysis is enabled; that feature is off by default.</p>
        <p>When you connect TikTok, we receive account and video details and available metrics such as views, likes, shares and comment counts. We use these to show and track videos and analyse their performance. Post Bridge does not publish to TikTok at launch.</p>
      </LegalSection>
      <LegalSection title="Required AI processing">
        <p>Post Bridge uses the Google Gemini API for core features such as caption generation, analysis and insights. You must agree to this processing to create an account. For these features, we send relevant inputs such as your brief, creator settings, images or video, captions and performance data. Where Instagram comment analysis is enabled, this can include selected comment text.</p>
        <p>On the paid tier, Google does not use your content to train its models. Prompts and responses may be logged for a limited period to detect misuse. If you no longer agree to AI processing, stop using Post Bridge and follow the Data Deletion Instructions to close your account.</p>
      </LegalSection>
      <LegalSection title="Hosting and service providers">
        <p>We host Post Bridge on Oracle Cloud Infrastructure in the Sydney region, Australia, and use OCI to store private media. Our verification email provider is Resend. Google processes AI inputs through Gemini. Meta and TikTok handle requests made to their platforms; for example, we make the required media available to Meta when you ask Post Bridge to publish an Instagram post.</p>
      </LegalSection>
      <LegalSection title="Sharing and overseas processing">
        <p>We do not sell your personal data. Google, Meta and TikTok may process data outside Australia under their own terms.</p>
      </LegalSection>
      <LegalSection title="Retention, deletion and your choices">
        <p>You can disconnect a social account or request account deletion in Settings. Disconnecting a platform and deleting your Post Bridge account are separate actions. We aim to complete account deletion within 30 days of your request, subject to any pending media cleanup. Account deletion is complete only after your account and associated data have been deleted from the live service and media cleanup has finished. Account deletion does not remove content already published on a social platform.</p>
        <p>The private OCI media bucket, postbridge-media, has no lifecycle policy or retention rules. Media objects stay there until manually deleted or removed during account deletion. Database backups are handled separately. Cloud database backup retention period: [TO CONFIRM].</p>
        <p>Use the Data Deletion Instructions to request deletion. Email <a className="underline" href="mailto:0927bob@gmail.com">0927bob@gmail.com</a> to request a copy of your personal information, ask us to correct it, or raise a privacy concern.</p>
      </LegalSection>
      <LegalSection title="Changes to this policy">
        <p>When we update this policy, we will update the date at the top of the page and post a notice on the site for material changes.</p>
      </LegalSection>
    </LegalPage>
  );
}
