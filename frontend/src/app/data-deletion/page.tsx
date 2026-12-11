import { LegalEmail, LegalList, LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Data Deletion | Post Bridge" };

export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Data Deletion"
      emailOnly
      summary={
        <>
          <li>
            You can delete your Post Bridge data in the app, by email, or by following the Meta instructions below.
          </li>
          <li>
            Deleting your account deletes your account data and uploaded content. Disconnecting one platform deletes
            that platform&apos;s tokens.
          </li>
          <li>Account deletion is aimed to complete within 30 days. Backups are removed as they rotate.</li>
        </>
      }
    >
      <LegalSection title="1. Delete from inside Post Bridge">
        <p>
          Delete your account from Post Bridge settings (or disconnect a single platform from the same place). Account
          deletion removes your account data and uploaded media and captions. Tokens for connected platforms are deleted
          when you disconnect them.
        </p>
      </LegalSection>
      <LegalSection title="2. Delete by email">
        <p>
          Email <LegalEmail /> from the email address on your Post Bridge account with the subject &quot;Delete my
          data&quot;. Tell us whether you want one connected account removed or the whole account deleted. We will
          confirm once it is done.
        </p>
      </LegalSection>
      <LegalSection title="3. Delete through Meta (Instagram / Facebook)">
        <p>
          If you connected Instagram, you can also request deletion through Meta: in Meta&apos;s settings, remove Post
          Bridge&apos;s access and request deletion of the data Post Bridge holds for that Instagram account. Follow the
          instructions on this page to request deletion by email or in the app.
        </p>
      </LegalSection>
      <LegalSection title="4. What is deleted, and what is kept">
        <LegalList>
          <li>
            Deleted: your account details, connected-platform tokens, uploaded media and captions, and the performance
            records linked to your account.
          </li>
          <li>
            Kept: nothing that identifies you. Aggregated statistics that no longer identify any person may be kept.
          </li>
          <li>Backups: copies in routine backups are removed as those backups rotate.</li>
        </LegalList>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Data-deletion questions: <LegalEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
