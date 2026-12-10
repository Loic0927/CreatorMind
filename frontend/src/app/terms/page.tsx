import { LegalPage, LegalSection } from "../../components/LegalPage";

export const metadata = { title: "Terms of Service | Post Bridge" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <LegalSection title="Operator and eligibility">
        <p>These terms apply to Post Bridge, operated by WANG, WEI, a sole trader trading as Post Bridge in South Brisbane QLD 4101, Australia. Questions can be sent to <a className="underline" href="mailto:0927bob@gmail.com">0927bob@gmail.com</a>.</p>
        <p>You must meet the minimum age of 16, the minimum age required by each platform you connect, and the minimum age required by the law where you live, whichever is highest. If you connect or manage an account for another person or organisation, including a brand or client, you must be authorised to do so.</p>
      </LegalSection>
      <LegalSection title="What the service does">
        <p>Post Bridge helps you create drafts and captions, track post performance and review insights. You can publish to Instagram through a supported connection. TikTok publishing is not available at launch. Connected platforms have their own terms and permissions, and changes to their APIs may affect the features available here.</p>
      </LegalSection>
      <LegalSection title="Connected platforms and posting approvals">
        <p>TikTok posting requires a separate TikTok Content Posting API audit and is not available at launch. Instagram posting is subject to Meta App Review and Advanced Access.</p>
      </LegalSection>
      <LegalSection title="Pricing">
        <ul className="list-disc space-y-1 pl-5">
          <li>Free: one connected account and a limited number of posts per month.</li>
          <li>Planned Pro: approximately US$5 per month, with multiple connected accounts, unlimited posting on supported platforms and full analysis. We will show the exact Pro price and limits in the app before you pay.</li>
        </ul>
        <p>We will not charge for Pro before the Instagram and TikTok posting approvals are in place.</p>
      </LegalSection>
      <LegalSection title="AI processing and generated content">
        <p>Core features use Google Gemini. You cannot register without agreeing to the AI processing described in the Privacy Policy. If you no longer agree, stop using the service and follow the Data Deletion Instructions to close your account.</p>
        <p>Review AI-generated content before using or publishing it. It may contain errors, and suggestions do not guarantee reach, engagement or other results.</p>
      </LegalSection>
      <LegalSection title="Your content and how you use the service">
        <p>You retain any rights you have in content you submit. You give Post Bridge permission to store, process and send that content as needed to provide the features you use. Submit only content you have permission to share and publish. Keep your verification codes and account access secure.</p>
        <p>Do not use Post Bridge to infringe rights, impersonate others, send spam or access accounts without permission. We may restrict or suspend access to address misuse or protect the service and its users.</p>
      </LegalSection>
      <LegalSection title="Closing your account">
        <p>You can request deletion in Settings or by following the Data Deletion Instructions. Closing your account does not remove content already published to a social platform. See the Privacy Policy for how we handle data after deletion.</p>
      </LegalSection>
      <LegalSection title="Availability and liability">
        <p>The service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the extent permitted by applicable law, Post Bridge is not liable for losses caused by a connected platform changing its API, rejecting a post or suspending an account.</p>
        <p>Nothing in these terms excludes rights or remedies that cannot be excluded under applicable law, including the Australian Consumer Law where it applies.</p>
      </LegalSection>
      <LegalSection title="Changes to these terms">
        <p>When we update these terms, we will update the date at the top of the page and post a notice on the site for material changes. Where permitted by law, continuing to use Post Bridge after the updated terms take effect means you accept them.</p>
      </LegalSection>
      <LegalSection title="Governing law">
        <p>These terms are governed by the laws of Queensland, Australia, subject to any rights that cannot be excluded under applicable law.</p>
      </LegalSection>
    </LegalPage>
  );
}
