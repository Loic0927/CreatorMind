import { LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Data Deletion Instructions | Post Bridge" };

export default function DataDeletionPage() {
  return (
    <LegalPage title="Data Deletion Instructions">
      <LegalSection title="Delete your Post Bridge account">
        <p>Sign in to Post Bridge on the web or in the mobile app. Open Settings, choose Delete account and confirm. If cloud media cleanup is pending, Post Bridge closes your account and retries the cleanup.</p>
      </LegalSection>
      <LegalSection title="Disconnect a single platform">
        <p>To keep your Post Bridge account but disconnect Instagram or TikTok, open Settings and disconnect that platform. Post Bridge removes the stored tokens for that connection. Disconnecting is separate from requesting deletion of data we already hold.</p>
      </LegalSection>
      <LegalSection title="Request deletion by email">
        <p>If you cannot sign in, or want to request deletion of Instagram data held by Post Bridge without closing your account, email <a className="underline" href="mailto:0927bob@gmail.com">0927bob@gmail.com</a> from the email address registered to your Post Bridge account. Use the subject &ldquo;Delete my data&rdquo; and tell us what you want deleted. Do not send passwords or verification codes.</p>
        <p>For email requests, we will reply to confirm once the requested deletion is complete.</p>
      </LegalSection>
      <LegalSection title="Request Instagram data deletion through Meta">
        <p>In Meta’s settings, find Post Bridge among your connected apps, remove its access and follow Meta’s instructions to request deletion of the Instagram data Post Bridge holds. You can also use the email instructions above to request deletion of that data, or delete your entire Post Bridge account in Settings.</p>
      </LegalSection>
      <LegalSection title="What deletion covers">
        <p>We aim to complete account deletion within 30 days of your request, subject to any pending media cleanup. Account deletion is complete only after your account and associated data have been deleted from the live service and media cleanup has finished. It does not delete your Instagram or TikTok account or remove posts you already published there. To remove a published post, use the relevant social platform.</p>
        <p>The private OCI media bucket, postbridge-media, has no lifecycle policy or retention rules. Media objects stay there until manually deleted or removed during account deletion. Database backups are handled separately. See the Privacy Policy for more information.</p>
      </LegalSection>
    </LegalPage>
  );
}
