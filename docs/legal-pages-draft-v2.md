# Post Bridge — Legal pages draft v2 (Privacy / Terms / Data Deletion)

Prepared: 2026-12-08 (Brisbane). Status: **draft for the user to review — not lawyer-reviewed, not yet published.**
Changes from v1 (2026-12-04): AI consent is now mandatory for registration; minimum age is now 16+; TikTok posting is not promised at launch; Instagram comment processing is conditional; deletion wording no longer promises immediate permanent deletion; YouTube Shorts / Threads removed from the launch service list until verified live.

Source facts used: domain https://postbridge.dev, OCI Australia East (Sydney), operator sole trader WANG, WEI trading as Post Bridge, ABN active from 14 Apr 2025, business name from 04 Dec 2026, QLD 4101, GST not registered, contact 0927bob@gmail.com. Meta App ID 1593927212185097. Instagram permissions: instagram_business_basic, instagram_business_content_publish, instagram_business_manage_comments, instagram_business_manage_insights. instagram_business_manage_messages NOT requested.

## Before publishing — fill in / check (do not publish with placeholders)
1. **Legal name and address:** Use `WANG, WEI trading as Post Bridge`. Public pages show only `South Brisbane QLD 4101, Australia` (user decision 2026-12-08) — do NOT publish the full street address from the ASIC Record of Registration, as it is also the residential address. The full address is held for Meta Business Verification only.
2. **ABN number:** insert only if the user wants it shown. Do not invent it.
3. **Email provider:** confirm from code which service sends login verification emails, e.g. SendGrid / SES / OCI Email Delivery / other. Name it in Privacy s.5. Do not guess.
4. **Analytics / error tracking:** confirm from code and production config whether any third-party analytics or error tracking is enabled. If none, write that there is none. Do not guess.
5. **Meta data-deletion callback:** do NOT claim a callback endpoint exists until it is found in code and tested. Launch with the Data Deletion Instructions URL (`/data-deletion`) plus in-app and email deletion. Only change the wording after the callback is verified.
6. **Retention / backups:** the 14 days in `scripts/oci/backup-postgres.sh` is for local files only. Confirm the real OCI backup retention period before writing any number. Until then, write "backups are removed as they rotate" with no number.
7. **Gemini:** confirm the actual Gemini API plan / tier in use. Do NOT promise "not used for training" until that is verified against Google's terms for that tier.
8. **Deletion flow:** `backend/auth_api.py` must be fixed first so a failed cloud-media cleanup does NOT return success. Privacy must not promise deletion is complete when it is only queued.
9. These are plain-English drafts for a small sole-trader app, not legal advice. Before launch, have them reviewed by a lawyer familiar with Australian privacy and consumer law.

Design note: English only for now; max width 720–760px, centred; title + Last updated + contact at top; "In short" box; numbered sections; tables for data / use / retention; callout boxes for Gemini processing and for Instagram/TikTok permissions; contact repeated at the bottom.

---

# 1. Privacy Policy — for `/privacy`

**Last updated: 8 December 2026**
**Contact: 0927bob@gmail.com — WANG, WEI trading as Post Bridge, South Brisbane QLD 4101, Australia**

## In short
- Post Bridge helps you post one short video or photo to Instagram at launch, and shows you how those posts performed. TikTok posting is not available at launch.
- We collect only what is needed to run that service: your account details, the social accounts you connect, the media and captions you upload, and the performance numbers those platforms return.
- AI processing with Google Gemini is required to use Post Bridge. It generates captions, analysis and insights from your media, captions and performance data. We do not sell your personal data.
- You can disconnect a platform or delete your account at any time; see "Retention and deletion" below and the Data Deletion page.

## 1. Who we are
Post Bridge is operated in Australia by WANG, WEI, a sole trader trading as Post Bridge, contact 0927bob@gmail.com. The service is hosted on Oracle Cloud (OCI) in Australia (Sydney region) and is available at https://postbridge.dev.

## 2. Data we collect

| Data | Examples | Why we collect it |
|---|---|---|
| Account data | Email address, 16+ declaration (no date of birth collected), sign-in details, record of the Privacy Policy and Terms version you accepted and when | To create and secure your account, confirm you meet the minimum age, and contact you about the service |
| Connected-platform data | Instagram / TikTok account handle, profile information, access tokens you authorise through those platforms | To connect, publish to Instagram, and fetch posts back from the accounts you choose. TikTok posting is not available at launch. |
| Content you upload | Short videos, photos, draft captions, hashtags | To generate copy, publish at your request, and analyse performance |
| Performance data | Views, likes, comments and other metrics returned by the connected platforms for your posts | To show you which posts performed best and suggest what to film next |
| Usage and technical data | Basic logs, device/browser information | To keep the service running, fix errors and prevent abuse |

We do not ask for your social-media passwords. Connections use each platform's own login (OAuth) and you can revoke access from that platform at any time.

## 3. Instagram data use
When you connect Instagram, we use the data Instagram returns only to provide the features you asked for: connecting your account, publishing content you choose to publish, tracking the performance of your posts, and showing you analysis and filming advice. Where comment analysis is enabled for your account, Instagram comment text (commenter, text, like count and timestamp) may also be processed for analysis. We do not use Instagram data for advertising to other people, and we do not share it except as described in section 5.

## 4. AI processing — required
Post Bridge uses Google Gemini to generate captions, hashtags, post analysis, insights and filming advice. This AI processing is required for all core features, so you cannot register or continue using Post Bridge without agreeing to it.

What may be sent to Google Gemini: the media you upload, draft captions, performance data, and, where comment analysis is enabled, Instagram comment excerpts. Gemini does not receive your social-media passwords. Content is processed under Google's terms for the Gemini service we use.

If you withdraw your agreement to AI processing, you will need to delete your account and stop using the service. Withdrawing agreement does not retract data already sent to Gemini for processing.

## 5. Sharing and service providers
We share data only with the providers needed to run the service: Oracle Cloud (hosting in Sydney), [Email provider — TO CONFIRM] (login verification emails), Meta / Instagram and TikTok (the platforms you connect, at your request), and Google Gemini (AI caption and analysis). [Analytics / error tracking — TO CONFIRM: name the service if any, or state that none is currently used.] We do not sell personal data. We may disclose data if required by Australian law. Data may be processed outside Australia by Google, Meta and TikTok under their own terms.

## 6. Hosting
Data is hosted on Oracle Cloud (OCI) in the Sydney region. Access is limited to what is needed to operate and support the service.

## 7. Retention and deletion
- Connected-platform tokens are deleted when you disconnect that account. Disconnecting stops new publishing and new data collection from that account. Posts already published to a platform stay on that platform unless you delete them there.
- Uploaded media, generated captions and performance data are kept while your account is active, so your history and analysis remain available.
- If you delete your account, we delete your account data, connected-platform tokens, uploaded media and captions, and the performance records linked to your account. We aim to complete account deletion within 30 days of your request. Copies in routine backups are removed as those backups rotate. [OCI backup retention period — TO CONFIRM.]
- To delete your data, use the Data Deletion page at https://postbridge.dev/data-deletion, delete your account in Post Bridge settings, or email 0927bob@gmail.com from the email address on your account. If you request deletion through Meta, follow the instructions on the Data Deletion page.

## 8. Your choices
You can disconnect Instagram or TikTok at any time from Post Bridge settings or from the platform itself. You can ask for a copy of your data or ask us to correct it by emailing 0927bob@gmail.com.

## 9. Changes to this policy
If this policy changes, the "Last updated" date above will change. Material changes will be noted on the site.

## Contact
Questions about privacy: 0927bob@gmail.com.

---

# 2. Terms of Service — for `/terms`

**Last updated: 8 December 2026**
**Contact: 0927bob@gmail.com — WANG, WEI trading as Post Bridge, South Brisbane QLD 4101, Australia**

## In short
- Post Bridge is a tool for creators: connect your accounts, upload once, get a caption, post to the platforms you choose, and learn what worked.
- You must be at least 16 years old to use Post Bridge. If you are in Australia, this reflects the Australian minimum age of 16 for Instagram, TikTok and similar platforms.
- AI processing is required for all core features. You are responsible for what you post and for keeping your connected accounts in good standing.
- The service is provided "as is" while posting approvals are pending; some platforms may only allow draft or limited posting until their review is complete.
- Free to start; Pro is about US$5/month. We will not charge for Pro before Instagram/TikTok posting approvals are through.

## 1. Service
Post Bridge lets you link social-media accounts (Instagram at launch; TikTok for account, video and performance data, with TikTok posting not available at launch pending its separate audit), upload a short video or photo, generate a caption with AI, publish it to the platforms you choose, and view performance analysis and filming advice for your posts.

## 2. Eligibility
You must be at least 16 years old to use Post Bridge, and at least the minimum age required by each platform you connect and by the law where you live, whichever is highest. If you manage an account for a brand or client, you must be authorised to do so. You are responsible for keeping your Post Bridge account credentials secure.

## 3. Connected platforms
- You connect each platform through its own login. Post Bridge acts only on the permissions you grant.
- You must follow each platform's terms and community rules. If a platform limits, suspends or revokes access, Post Bridge may not be able to publish to it.
- TikTok posting is subject to TikTok's separate Content Posting API audit. Before that audit is passed, TikTok posting is not available. Meta/Instagram posting is subject to Meta's App Review and Advanced Access.
- You can disconnect a platform at any time.

## 4. Your content
- You keep ownership of the videos, photos and captions you upload.
- You must have the rights to post what you upload, and it must not infringe anyone else's rights or break the law.
- By uploading, you give Post Bridge permission to process, display and transmit that content only as needed to provide the service (including sending it to Google Gemini for caption generation and analysis, and to the platforms you choose to publish to).
- You are responsible for checking AI-generated captions before you publish them.

## 5. AI features
Captions, hashtags and analysis are generated with Google Gemini and are suggestions, not guarantees. Performance advice is based on the data returned by the connected platforms. Post Bridge does not guarantee views, followers or income. AI processing is required for all core features; if you do not agree to it, you cannot register or use Post Bridge.

## 6. Pricing
- Free: 1 connected account, limited posts per month.
- Pro: about US$5/month — multiple accounts, unlimited posting, full analysis. Exact Pro limits will be shown in the app before you pay.
- We will not enable Pro charging before Instagram/TikTok posting approvals are through.

## 7. Data and retention
Hosting is on Oracle Cloud (OCI) in Sydney. Account deletion, retention and Meta data-deletion handling are described in the Privacy Policy and on the Data Deletion page at https://postbridge.dev/data-deletion.

## 8. Acceptable use
Do not use Post Bridge to post unlawful, misleading or infringing content, to spam, to impersonate another account, or to interfere with the service or other users. We may suspend or close an account that breaches these terms or a connected platform's rules.

## 9. Availability and liability
The service is provided "as is" and "as available". To the extent permitted by Australian law, Post Bridge is not liable for loss caused by a connected platform changing its API, rejecting a post, or suspending an account. Nothing in these terms excludes rights you have under Australian Consumer Law that cannot be excluded.

## 10. Changes
We may update these terms; the "Last updated" date above will change. Continued use after a change means you accept the updated terms. We will note material changes on the site.

## 11. Governing law
These terms are governed by the laws of Queensland, Australia.

## Contact
Support and legal contact: 0927bob@gmail.com.

---

# 3. Data Deletion — for `/data-deletion`

**Last updated: 8 December 2026**
**Contact: 0927bob@gmail.com**

## In short
- You can delete your Post Bridge data in the app, by email, or by following the Meta instructions below.
- Deleting your account deletes your account data and uploaded content. Disconnecting one platform deletes that platform's tokens.
- Account deletion is aimed to complete within 30 days. Backups are removed as they rotate.

## 1. Delete from inside Post Bridge
Delete your account from Post Bridge settings (or disconnect a single platform from the same place). Account deletion removes your account data and uploaded media and captions. Tokens for connected platforms are deleted when you disconnect them.

## 2. Delete by email
Email 0927bob@gmail.com from the email address on your Post Bridge account with the subject "Delete my data". Tell us whether you want one connected account removed or the whole account deleted. We will confirm once it is done.

## 3. Delete through Meta (Instagram / Facebook)
If you connected Instagram, you can also request deletion through Meta: in Meta's settings, remove Post Bridge's access and request deletion of the data Post Bridge holds for that Instagram account. Follow the instructions on this page to request deletion by email or in the app. [Do NOT add a sentence claiming Post Bridge handles Meta's automated data-deletion callback until that endpoint is verified in code and tested.]

## 4. What is deleted, and what is kept
- Deleted: your account details, connected-platform tokens, uploaded media and captions, and the performance records linked to your account.
- Kept: nothing that identifies you. Aggregated statistics that no longer identify any person may be kept.
- Backups: copies in routine backups are removed as those backups rotate. [OCI backup retention period — TO CONFIRM.]

## Contact
Data-deletion questions: 0927bob@gmail.com.
