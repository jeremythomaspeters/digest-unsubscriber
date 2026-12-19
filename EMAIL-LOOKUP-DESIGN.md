# Email lookup design — Snail Mail Unsubscriber

Status: **built Dec 19, 2026** (Code.gs `handleFindCompanyEmailClick` + `lookupCompanyEmail_`, `findCompanyEmailViaGemini_`, `verifyEmailOnPage_`; `script.external_request` scope added, 6 scopes total; PRIVACY.md/README.md/docs/privacy.html/marketplace-rejection-fixes.md updated). Not yet pasted into the Apps Script editor, not yet re-authorized, not yet live-tested with a key. Test files: `/tmp/test-email-lookup.js` (26 checks pass), `/tmp/test-regression.js` (parser output unchanged).

## Goal

When a sender is not in the known-sender directory, the add-on today can only ask
the user to type the company email. This feature finds the company's *published*
opt-out/contact email from the sender name and return address — and only offers it
if the email is verified as actually published on the company's own site. A guessed
email is never shown as if it were real.

## How it works

1. On a no-known-email card, next to "Enter Company Email", a new button:
   **"Find contact email"**.
2. Tapping it calls `handleFindCompanyEmailClick` with the sender name and the
   return address (from OCR or the digest text).
3. Server side, in order:
   a. **Search** — call the Gemini API with Google Search grounding:
      "Find the customer-service or opt-out contact email for [company name]
      [city/state from the return address, if any]. Return the email address
      and the URL of the page it is published on. If no email is published,
      say so." Model: `gemini-3.5-flash-lite` (already verified working).
   b. **Verify** — fetch the cited URL with `UrlFetchApp` and check:
      - the email string appears verbatim in the fetched page, AND
      - the page's domain plausibly belongs to the company (domain contains
        the company-name slug, or the domain is one the search cited for it).
      Only if both pass is the email offered. If the email is not on the page,
      treat it as not found — do not show it.
   c. **Present** — the card shows: "Found: email@example.com — published at
      <url>" with two buttons: "Use this email" (creates the opt-out draft,
      same as the manual path) and "Not right" (falls back to manual entry).
      Nothing is sent automatically, and nothing is filled in without the
      user confirming.
   d. **Cache** — verified results are stored in User Properties keyed by
      normalized sender name, so repeat mailpieces from the same sender do not
      re-query. Only verified results are cached, never guesses, and the user
      can correct a cached entry by using manual entry.
4. If no email is published (common — many companies only offer a form or a
   phone), the search may return the official opt-out page URL instead. That
   is verified only by a successful fetch (page exists), and the card labels
   it as a page link, not an email.

## The verification rule (the whole point)

The LLM is used to *find* a candidate, never to *vouch* for it. The fetch check
is the guard against hallucinated addresses: an email that does not literally
appear on the company's own page is never offered. This is what makes the
feature trustworthy instead of a guesser.

## API key — the user's test key is NOT used

the user's existing Gemini API key was set up for test purposes only. It must not
be used for the add-on, and no key is ever hard-coded in Code.gs.

- **Recommended: user supplies their own key (BYOK).** The add-on's home card
  gets a settings section where the user pastes a Gemini API key, stored in
  their own User Properties (private to their account, never leaves it except
  in the lookup call itself). the user pays nothing per lookup. Downside: setup
  friction — a user without a key cannot use the feature. The feature is
  optional; the add-on works without it. If no key is set, tapping "Find
  contact email" shows the settings card explaining the key and linking to
  Google AI Studio to get one.
- **Alternative: the user funds a production key.** A separate key created just
  for the add-on, stored in Script Properties (never in code). He pays for
  every user's lookups, so it needs per-user rate limits plus the cache above.
  Not recommended for a public listing unless he wants a zero-setup
  experience and accepts the cost.
- The code reads the key from User Properties first, and falls back to Script
  Properties only if a production key is ever set — so the BYOK build can grow
  the funded option later without a rewrite.

## Cost (Gemini API, checked Dec 19, 2026)

Grounding with Google Search on Gemini 3 and newer models: a paid-tier key
(billing enabled) includes 5,000 free search requests per month, then $14
per 1,000 search queries; default cap 1,500 requests per day. Grounding is
NOT available on the free tier for Gemini 3+ models, so a BYOK user needs
billing enabled on their key's project — the first 5,000 searches a month
are still free. Token costs for Flash-Lite are small next to that. One
lookup is one prompt running a few searches, so after the free allowance it
costs roughly $0.01–$0.05.

Model note: `gemini-2.5-flash-lite` was retired for new users (the API
returns 404 "no longer available to new users" and points to 3.5), so the
lookup uses `gemini-3.5-flash-lite` — the model already verified working.
The 2.5 free-tier grounding allowance (500/day) no longer applies.

That pricing is why BYOK works: a normal user's own free 5,000/month covers
their lookups entirely. Funding it centrally would put every user's lookups on
the user's bill instead.

## Scopes and permissions

New scope: `https://www.googleapis.com/auth/script.external_request`
(UrlFetchApp). Total becomes **6 scopes**. It must be added in all three places,
exactly matching (the Dec 16 rejection was partly a scope mismatch):

- `appsscript.json` (oauthScopes)
- OAuth consent screen → Data Access
- Marketplace SDK → App Configuration

Everyone (including the user) must re-authorize to approve the new scope, and
`marketplace-rejection-fixes.md` must be updated from 5 scopes to 6.

**Sequencing warning:** the OAuth verification retry is currently planned for
~Dec 19, 7:30 PM ET (24 hours after the verification file was restored).
Adding a scope changes the scope list, so verification should happen *after*
this feature's scope is settled — otherwise the verification would be done
with 5 scopes and need redoing for 6. Decide on this feature before retrying
verification.

## Privacy policy

New "Optional email lookup" section in PRIVACY.md (and the docs/Wix pages when
they are updated): what is sent (sender name and return address only), to whom
(Google's Gemini API), that it is sent only when the user taps the button, that
a BYOK key is stored in the user's own User Properties and never shared, and
that verified results are cached per sender. Effective date bumped. The lookup
is off unless the user sets a key and taps the button.

## Failure modes

- No published email → card says so, offers the opt-out page/phone if the
  search found one, else manual entry.
- Search or API failure → the error is shown; manual entry stays available.
- Email found but not verifiable on the cited page → treated as not found.
- No API key set → settings card, not an error.

## Testing plan

- Node tests for the verifier: email-in-page check, domain plausibility check,
  negative cases (email absent from the page, wrong-domain page).
- Live tests against known senders:
  - Capital One → must return "none found" (no published opt-out email;
    its route is OptOutPrescreen / phone). This is the key negative test:
    the feature must not invent one.
  - Giant Food Stores → `info@giantfoodstores.com` is published; the lookup
    should agree with the directory entry.
  - Community Ambulance Association of Ambler → `support@amblerambulance.org`
    is published in their site footer; the lookup should agree.
- Cache test: a second lookup for the same sender makes no API call.
- Scope test: re-authorize with the 6 scopes and confirm the lookup works
  from the add-on, not just the editor.

**Dec 19, 2026 test note:** the live grounded-search test could not run —
the user's test Gemini key returned HTTP 429 (quota exhausted) on both calls,
so testing stopped there per the rate-limit rules (no retries). The request
shape (`tools: [{google_search: {}}]`, `groundingMetadata.groundingChunks`)
was confirmed from Google's own JS SDK sample instead, and the verifier,
parser, orchestration, and cache were all tested locally with stubbed
responses (26 checks pass). The three live cases above still need running
with the user's own key once he sets it in the add-on — that is the real test
of the feature.

## What it does NOT do

- Never auto-sends anything; the draft is created only on the user's tap.
- Never shows an unverified email as if it were verified.
- Never uses the user's test Gemini key; never hard-codes any key in Code.gs.
- Never replaces the directory: a directory match still wins over a lookup,
  and a lookup result for a sender can be promoted into the directory by hand
  once verified.

## Open decisions (the user's)

1. BYOK (recommended) or the user-funded production key? — **Built BYOK-first
   Dec 19, 2026** (user key from User Properties; Script Properties fallback
   exists if a production key is ever set). He tapped "Build it now" after
   the BYOK recommendation.
2. Build it now, or hold it until after the Marketplace resubmission (adding
   the scope now delays the verification retry; adding it later means a
   second verification round)? — **Build now (Dec 19, 2026).** Consequence:
   the OAuth verification retry should now happen with **6 scopes** — add
   `script.external_request` to the consent screen Data Access and the
   Marketplace SDK App Configuration first, then retry verification
   (the ~Dec 19, 7:30 PM ET retry should wait for the scope to be added).
