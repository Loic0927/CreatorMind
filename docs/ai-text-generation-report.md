# AI text generation boundaries

Updated: 2026-11-25.

This document describes the active PostBridge behavior. Historical `post_summary`, `post_feedback`, and
`_feedback_media` paths were removed; they are available only in Git history.

## Consent and execution boundary

Before Gemini receives any data, the account must explicitly grant AI-processing consent. The consent
dialog explains that selected media, captions, comment text, and performance facts can be sent to Google
Gemini. Revocation removes the user's generated-text cache.

Generation runs only from background/write-side workflows: account/login sync, a tracked-post refresh,
new tracking, or worker snapshot capture. `GET /tracked-posts/{id}` and `GET /insights/account` only read
persisted metrics and generated-text caches; they do not download media or call Gemini.

## Summary

`backend/services/feedback.py` builds qualifying facts from snapshot history and same-format account
comparisons. The fact set includes growth stage, accumulation pace, historical comparisons, reach/engagement
relationships, watch time when supplied by Instagram, and separate same-format peer comparisons for views,
saves, shares, and comments. Each interaction fact carries its peer count and percentile; unavailable signals
are explicitly `unknown`. An additional `interaction_outlier` fact names a high/low split such as
`views_high_comments_low` when the evidence supports one. No per-second retention or other unavailable API
data is inferred.

Gemini receives those structured facts and, on a cache miss, optionally one bounded media input. Its response
is a JSON object with `diagnosis`, an `evidence` array of `{fact_id, statement}` items, `hypothesis`,
`experiment`, `measure`, and `do_not_change`. Evidence must cite qualifying fact ids. Numbers may be
restated only when present in the fact payload; causal explanations must be labelled hypotheses, and invented
numbers, guarantees, and causation stated as fact are rejected. No consent produces the same structured shape
from a deterministic fact template before it is rendered for the existing Summary text field.

The Summary cache key contains the fact payload, selected provider signature, prompt version, and stable
media identity. It does not contain downloaded media bytes.

## Audience summary

`backend/services/insight_texts.py::audience_description` receives only bounded, non-owner, stored
comment text after comment permission and AI consent are both present. It never receives commenter names
or provider IDs. Analyze may still display up to 20 privacy-safe raw comment items (`text`, `like_count`,
`timestamp`) without author information. Without consent, its state is `consent_required` and raw items
remain available where comment access is enabled.

## Account Insight

Instagram and TikTok require AI consent and at least six mature posts of the same format with usable
metrics. The service averages per-signal percentiles and picks the best and two weakest posts. A
challenger must beat an existing selection by at least five percentile points in the relevant direction.
If the best post is no longer tracked or its group is no longer eligible, the service selects a new group.

Each platform has a separate `account_insight:<platform>` cache that stores the selection and validated
text. The input hash contains only the platform, best ID, sorted weakest IDs, fingerprints of the selected
posts' saved Analyze summaries and stronger/weaker signals (or `"none"`), the account-context hash, and
`INSIGHT_VERSION`. Live counts, captions and comment themes do not invalidate the text on their own.
The response always uses the latest thumbnails and headline metric.

The prompt receives the selected posts' metrics, captions, saved Analyze output, and bounded, anonymized
comment themes when available. Missing Analyze output is marked `analysis_available=false`; Insight never
runs media analysis. The model returns JSON with strengths, weaknesses that contrast with the best post,
and a recipe that changes at most two variables. Invalid JSON or schema output gets one retry. If
generation still fails, the previous text stays visible as `ready`; without previous text, the status
is `none`. An unchanged input hash does not call the model again.

Clients receive `insight` and `insight_status`. `next_post_suggestion` remains available to old clients,
and the legacy `reflection:latest-post` cache remains readable during rollout.

## Reliability and audit

Gemini calls use the maintained `google-genai` SDK with a system instruction, temperature, maximum output
tokens, optional JSON response schema, and SDK timeout. Summary uses low thinking with a 2,048-token combined
thinking/output budget so reasoning tokens cannot routinely exhaust the response before its structured JSON
is complete. If a provider/configuration error or output validation failure occurs, audience and suggestion
caches keep their last known-good text. Summary falls back to a deterministic validated template. Persistent
AI-generation logs retain bounded raw response text, token-usage metadata, and the provider finish reason for
30 days, including malformed structured responses used to diagnose truncation.
