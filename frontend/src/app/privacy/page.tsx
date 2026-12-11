import { LegalCallout, LegalEmail, LegalList, LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Privacy Policy | Post Bridge" };

const dataRows = [
  [
    "Account data",
    "Email address, 16+ declaration (no date of birth collected), sign-in details, record of the Privacy Policy and Terms version you accepted and when",
    "To create and secure your account, confirm you meet the minimum age, and contact you about the service",
  ],
  [
    "Connected-platform data",
    "Instagram / TikTok account handle, profile information, access tokens you authorise through those platforms",
    "To connect, publish to Instagram, and fetch posts back from the accounts you choose. TikTok posting is not available at launch.",
  ],
  [
    "Content you upload",
    "Short videos, photos, draft captions, hashtags",
    "To generate copy, publish at your request, and analyse performance",
  ],
  [
    "Performance data",
    "Views, likes, comments and other metrics returned by the connected platforms for your posts",
    "To show you which posts performed best and suggest what to film next",
  ],
  [
    "Usage and technical data",
    "Basic logs, device/browser information",
    "To keep the service running, fix errors and prevent abuse",
  ],
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary={
        <>
          <li>
            Post Bridge helps you post one short video or photo to Instagram at launch, and shows you how those posts
            performed. TikTok posting is not available at launch.
          </li>
          <li>
            We collect only what is needed to run that service: your account details, the social accounts you connect,
            the media and captions you upload, and the performance numbers those platforms return.
          </li>
          <li>
            AI processing with Google Gemini is required to use Post Bridge. It generates captions, analysis and
            insights from your media, captions and performance data. We do not sell your personal data.
          </li>
          <li>
            You can disconnect a platform or delete your account at any time; see &quot;Retention and deletion&quot;
            below and the{" "}
            <a className="underline" href="/data-deletion">
              Data Deletion page
            </a>
            .
          </li>
        </>
      }
    >
      <LegalSection title="1. Who we are">
        <p>
          Post Bridge is operated in Australia by WANG, WEI, a sole trader trading as Post Bridge, contact{" "}
          <LegalEmail />. The service is hosted on Oracle Cloud (OCI) in Australia (Sydney region) and is available at{" "}
          <a className="underline" href="/">
            https://postbridge.dev
          </a>
          .
        </p>
      </LegalSection>
      <LegalSection title="2. Data we collect">
        <div
          className="overflow-x-auto rounded-xl border border-line"
          role="region"
          aria-label="Data we collect"
          tabIndex={0}
        >
          <table className="w-full min-w-[30rem] border-collapse text-left text-sm leading-6">
            <thead className="bg-canvas text-ink">
              <tr>
                {["Data", "Examples", "Why we collect it"].map((column) => (
                  <th key={column} scope="col" className="p-3">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dataRows.map(([label, examples, purpose]) => (
                <tr key={label} className="border-t border-line align-top">
                  <th scope="row" className="p-3 text-ink">
                    {label}
                  </th>
                  <td className="p-3">{examples}</td>
                  <td className="p-3">{purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          We do not ask for your social-media passwords. Connections use each platform&apos;s own login (OAuth) and you
          can revoke access from that platform at any time.
        </p>
      </LegalSection>
      <LegalSection title="3. Instagram data use">
        <p>
          When you connect Instagram, we use the data Instagram returns only to provide the features you asked for:
          connecting your account, publishing content you choose to publish, tracking the performance of your posts, and
          showing you analysis and filming advice. Where comment analysis is enabled for your account, Instagram comment
          text (commenter, text, like count and timestamp) may also be processed for analysis. We do not use Instagram
          data for advertising to other people, and we do not share it except as described in section 5.
        </p>
      </LegalSection>
      <LegalCallout>
        <LegalSection title="4. AI processing — required">
          <p>
            Post Bridge uses Google Gemini to generate captions, hashtags, post analysis, insights and filming advice.
            This AI processing is required for all core features, so you cannot register or continue using Post Bridge
            without agreeing to it.
          </p>
          <p>
            What may be sent to Google Gemini: the media you upload, draft captions, performance data, and, where
            comment analysis is enabled, Instagram comment excerpts. Gemini does not receive your social-media
            passwords. Content is processed under Google&apos;s terms for the Gemini service we use.
          </p>
          <p>
            If you withdraw your agreement to AI processing, you will need to delete your account and stop using the
            service. Withdrawing agreement does not retract data already sent to Gemini for processing.
          </p>
        </LegalSection>
      </LegalCallout>
      <LegalSection title="5. Sharing and service providers">
        <p>
          We share data only with the providers needed to run the service: Oracle Cloud (hosting in Sydney), Resend
          (login verification emails), Meta / Instagram and TikTok (the platforms you connect, at your request), and
          Google Gemini (AI caption and analysis). We do not currently use third-party analytics or error-tracking
          services. We do not sell personal data. We may disclose data if required by Australian law. Data may be
          processed outside Australia by Google, Meta and TikTok under their own terms.
        </p>
      </LegalSection>
      <LegalSection title="6. Hosting">
        <p>
          Data is hosted on Oracle Cloud (OCI) in the Sydney region. Access is limited to what is needed to operate and
          support the service.
        </p>
      </LegalSection>
      <LegalSection title="7. Retention and deletion">
        <LegalList>
          <li>
            Connected-platform tokens are deleted when you disconnect that account. Disconnecting stops new publishing
            and new data collection from that account. Posts already published to a platform stay on that platform
            unless you delete them there.
          </li>
          <li>
            Uploaded media, generated captions and performance data are kept while your account is active, so your
            history and analysis remain available.
          </li>
          <li>
            If you delete your account, we delete your account data, connected-platform tokens, uploaded media and
            captions, and the performance records linked to your account. We aim to complete account deletion within 30
            days of your request. Copies in routine backups are removed as those backups rotate.
          </li>
          <li>
            To delete your data, use the Data Deletion page at{" "}
            <a className="underline" href="/data-deletion">
              https://postbridge.dev/data-deletion
            </a>
            , delete your account in Post Bridge settings, or email <LegalEmail /> from the email address on your
            account. If you request deletion through Meta, follow the instructions on the Data Deletion page.
          </li>
        </LegalList>
      </LegalSection>
      <LegalSection title="8. Your choices">
        <p>
          You can disconnect Instagram or TikTok at any time from Post Bridge settings or from the platform itself. You
          can ask for a copy of your data or ask us to correct it by emailing <LegalEmail />.
        </p>
      </LegalSection>
      <LegalSection title="9. Changes to this policy">
        <p>
          If this policy changes, the &quot;Last updated&quot; date above will change. Material changes will be noted on
          the site.
        </p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Questions about privacy: <LegalEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
