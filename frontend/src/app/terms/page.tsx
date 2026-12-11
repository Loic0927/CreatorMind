import { LegalCallout, LegalEmail, LegalList, LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Terms of Service | Post Bridge" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      summary={
        <>
          <li>
            Post Bridge is a tool for creators: connect your accounts, upload once, get a caption, post to the platforms
            you choose, and learn what worked.
          </li>
          <li>
            You must be at least 16 years old to use Post Bridge. If you are in Australia, this reflects the Australian
            minimum age of 16 for Instagram, TikTok and similar platforms.
          </li>
          <li>
            AI processing is required for all core features. You are responsible for what you post and for keeping your
            connected accounts in good standing.
          </li>
          <li>
            The service is provided &quot;as is&quot; while posting approvals are pending; some platforms may only allow
            draft or limited posting until their review is complete.
          </li>
          <li>
            Free to start; Pro is about US$5/month. We will not charge for Pro before Instagram/TikTok posting approvals
            are through.
          </li>
        </>
      }
    >
      <LegalSection title="1. Service">
        <p>
          Post Bridge lets you link social-media accounts (Instagram at launch; TikTok for account, video and
          performance data, with TikTok posting not available at launch pending its separate audit), upload a short
          video or photo, generate a caption with AI, publish it to the platforms you choose, and view performance
          analysis and filming advice for your posts.
        </p>
      </LegalSection>
      <LegalSection title="2. Eligibility">
        <p>
          You must be at least 16 years old to use Post Bridge, and at least the minimum age required by each platform
          you connect and by the law where you live, whichever is highest. If you manage an account for a brand or
          client, you must be authorised to do so. You are responsible for keeping your Post Bridge account credentials
          secure.
        </p>
      </LegalSection>
      <LegalCallout>
        <LegalSection title="3. Connected platforms">
          <LegalList>
            <li>
              You connect each platform through its own login. Post Bridge acts only on the permissions you grant.
            </li>
            <li>
              You must follow each platform&apos;s terms and community rules. If a platform limits, suspends or revokes
              access, Post Bridge may not be able to publish to it.
            </li>
            <li>
              TikTok posting is subject to TikTok&apos;s separate Content Posting API audit. Before that audit is
              passed, TikTok posting is not available. Meta/Instagram posting is subject to Meta&apos;s App Review and
              Advanced Access.
            </li>
            <li>You can disconnect a platform at any time.</li>
          </LegalList>
        </LegalSection>
      </LegalCallout>
      <LegalSection title="4. Your content">
        <LegalList>
          <li>You keep ownership of the videos, photos and captions you upload.</li>
          <li>
            You must have the rights to post what you upload, and it must not infringe anyone else&apos;s rights or
            break the law.
          </li>
          <li>
            By uploading, you give Post Bridge permission to process, display and transmit that content only as needed
            to provide the service (including sending it to Google Gemini for caption generation and analysis, and to
            the platforms you choose to publish to).
          </li>
          <li>You are responsible for checking AI-generated captions before you publish them.</li>
        </LegalList>
      </LegalSection>
      <LegalSection title="5. AI features">
        <p>
          Captions, hashtags and analysis are generated with Google Gemini and are suggestions, not guarantees.
          Performance advice is based on the data returned by the connected platforms. Post Bridge does not guarantee
          views, followers or income. AI processing is required for all core features; if you do not agree to it, you
          cannot register or use Post Bridge.
        </p>
      </LegalSection>
      <LegalSection title="6. Pricing">
        <LegalList>
          <li>Free: 1 connected account, limited posts per month.</li>
          <li>
            Pro: about US$5/month — multiple accounts, unlimited posting, full analysis. Exact Pro limits will be shown
            in the app before you pay.
          </li>
          <li>We will not enable Pro charging before Instagram/TikTok posting approvals are through.</li>
        </LegalList>
      </LegalSection>
      <LegalSection title="7. Data and retention">
        <p>
          Hosting is on Oracle Cloud (OCI) in Sydney. Account deletion, retention and Meta data-deletion handling are
          described in the Privacy Policy and on the Data Deletion page at{" "}
          <a className="underline" href="/data-deletion">
            https://postbridge.dev/data-deletion
          </a>
          .
        </p>
      </LegalSection>
      <LegalSection title="8. Acceptable use">
        <p>
          Do not use Post Bridge to post unlawful, misleading or infringing content, to spam, to impersonate another
          account, or to interfere with the service or other users. We may suspend or close an account that breaches
          these terms or a connected platform&apos;s rules.
        </p>
      </LegalSection>
      <LegalSection title="9. Availability and liability">
        <p>
          The service is provided &quot;as is&quot; and &quot;as available&quot;. To the extent permitted by Australian
          law, Post Bridge is not liable for loss caused by a connected platform changing its API, rejecting a post, or
          suspending an account. Nothing in these terms excludes rights you have under Australian Consumer Law that
          cannot be excluded.
        </p>
      </LegalSection>
      <LegalSection title="10. Changes">
        <p>
          We may update these terms; the &quot;Last updated&quot; date above will change. Continued use after a change
          means you accept the updated terms. We will note material changes on the site.
        </p>
      </LegalSection>
      <LegalSection title="11. Governing law">
        <p>These terms are governed by the laws of Queensland, Australia.</p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Support and legal contact: <LegalEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
