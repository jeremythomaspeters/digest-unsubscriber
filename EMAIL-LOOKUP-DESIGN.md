# Email lookup design — Snail Mail Unsubscriber

Status: **built Dec 19, 2026** (Code.gs `lookupCompanyEmail_`, `findCompanyEmailViaGemini_`; `script.external_request` scope added, 6 scopes total; PRIVACY.md/README.md/docs/privacy.html/marketplace-rejection-fixes.md updated). **Changed Dec 24, 2026 (option B, branch `claude-review-allowlist`): the page-fetch verification was removed** — the lookup is now search-only (see below). `verifyEmailOnPage_`, `checkPageExists_` and the host-matching helpers are deleted; test file is now `tests/test-lookup-search-only.js` (27 checks pass). **Changed Dec 24, 2026 (inline lookup): the "Find contact email" button and `handleFindCompanyEmailClick` are deleted** — the lookup runs when the opt-out card opens and its results land on the card itself, below the return address / opt-out form section; new test file `tests/test-optout-lookup-inline.js` (11 checks pass). **Changed Dec 24, 2026: the manual "Enter Company Email" box is hidden when no published email is found** (nothing published, or only an opt-out page) — there is nothing to draft to, and the box would only invite a guessed address; and the lookup prompt now asks for a physical-mail opt-out page, not an email unsubscribe page (Capital One's lookup page was email-only — its mail opt-out is OptOutPrescreen). Test file now 20 checks pass. **Changed Dec 24, 2026: the lookup's pages are links, not plain text to copy** — the source page is an "Open Source Page" button and the opt-out page an "Open Opt-Out Page" button, and `openLinkUrlPrefixes` is just the match-all wildcard `"*"` so any company's page opens. **Changed Dec 24, 2026: the wildcard is back — the user got the wildcard-only manifest to save in the editor**, so the earlier save failure was not the wildcard after all (most likely the Drive Services conflict or stale editor state). The manifest is `["*"]` again and the Code.gs coverage gate is gone: a page is a button whenever it is a well-formed https address the search actually cited (`usableLookupUrl_`); otherwise it is left out entirely — not as a button, not as plain text. Test files: test-lookup-search-only.js 34 checks, test-optout-lookup-inline.js 26 checks, test-allowlist-coverage.js 13 checks pass. **Changed Dec 24, 2026: the hardcoded openLinkUrlPrefixes list is gone — the manifest is just the wildcard `"*"`** (the user prefers the wildcard over the hardcoded list). Not yet pasted into the Apps Script editor, not yet re-authorized, not yet live-tested with a key. **Changed Dec 25, 2026: phone numbers and physical mail are no longer offered as opt-out options** — the card header no longer says "Use Return Address", the return address is shown only as the identifier the web lookup uses, and the not-found text points to the registries. **Changed Dec 25, 2026: the lookup now returns the best published contact email, not just an opt-out address** — when a company publishes no opt-out email, Gemini returns its best published general contact email (privacy, customer service, or broker/employer contact) so the card can offer a draft; the UHC lookup had returned "none found" even though `clientserviceoperations@uhc.com` is published. the user's call: automation over exactness — the card still labels it "Found by search, not checked" and tells the user to check it on the company's site first. **Changed Dec 25, 2026 (AI-only): the hardcoded known-sender directory is deleted** — no company names, aliases, emails, webUrls, mailing addresses, or notes are stored in the code any more. Gemini identifies the sender from the OCR text (`identifySenderViaGemini_`, plain extraction, no Search grounding) and finds the contact email and opt-out page (`findCompanyEmailViaGemini_`), both at runtime. The same-page dedup against the directory's opt-out form is gone with it. Suite 203/203 (test-fix2-ocr-aliases.js is now the AI identification tests, 13 checks; test-optout-lookup-inline.js 28 checks; test-regression-smoke.js 20 checks). **Changed Dec 25, 2026 (second pass):** when the first pass finds nothing at all, a second search asks only for the general contact email (contact, terms, and about pages) — the library's questions@wvpl.org, published on its terms page, was missed by the opt-out-framed first pass. Suite 215/215. **Changed Dec 25, 2026 (no manual email box, broker sheets):** the manual "Enter Company Email" box is never shown for any company — the add-on only ever drafts to an address the search found; and both lookup prompts now tell Gemini to check broker/employer contact sheets, which are often PDF files (UHC's clientserviceoperations@uhc.com lives only in its broker/employer contact-sheet PDFs, which the search kept missing). Suite 219/219. **Changed Dec 25, 2026 (automatic cache refresh):** saved lookup results now expire after 7 days instead of 30 — there is no manual correction any more, so a wrong saved result must re-check itself automatically. Repeat mailpieces within the week still use the cache. Suite 220/220. **Changed Dec 25, 2026 (second pass runs on page-only; email-preferences pages rejected):** a first-pass opt-out page no longer ends the email search — Capital One returned its manage-email-preferences page and the lookup never even tried to find an email. The second pass now runs whenever the first pass returned no email, and a second-pass find keeps the first-pass page. The first-pass prompt also says an email-preferences/unsubscribe page is not a physical-mail opt-out page (optOutPageUrl null). The error card no longer mentions entering an email yourself — the manual box is gone. Suite 223/223. **Changed Dec 25, 2026 (second pass accepts reputable third-party pages):** when the company's own site publishes no email at all, the second pass accepts a general contact email published on a reputable third-party page — for example the BBB profile (Capital One's complaints@capitalone.com lives on BBB, not capitalone.com). The company's own site is still preferred; the third-party page is only a fallback. Suite 225/225. **Changed Dec 25, 2026 (Email Lookup moves to the ⋮ menu):** the Gemini API key settings are off the home card and on their own card, opened from the add-on's ⋮ menu ("Email Lookup", new universal action `handleOpenLookupCard` in appsscript.json; no new scopes). Same section, same text and status line, same key-box hide once a key is saved; Save/Clear refresh the lookup card now. The no-key opt-out card points there too ("Open Email Lookup" instead of "Open Home Card"). PRIVACY.md and docs/privacy.html updated to match. Suite 232/232. **Changed Dec 25, 2026 (same-name disambiguation):** both lookup passes now use the return address to tell same-name companies apart — search the name together with the mailing address, identify the company's official website first, and never return an email from a different company that shares the name. The Saber case: bare "Saber" returned info@thesabercompany.com (The Saber Company, Netherlands) instead of Saber Healthcare Group (saberhealth.com, contact@saberhealth.com); Google's Web Guide found the right one by searching the name with the return address PO Box 6508, Carol Stream, IL 60197. The second pass now takes the return address too. New test file tests/test-lookup-disambiguation.js (16 checks). Suite 285/285.

## Goal

The add-on finds the company's *published* opt-out/contact email from the
sender name and return address — and labels every address it finds "Found
by search, not checked", never "verified". The add-on never fetches company
pages, so the check is left to the user: the opt-out card links the source
page and tells the user to check the address on the company's site before
using it. A guessed email is never shown as if it had been checked, and a
page is only linked when it is a well-formed address the search actually
cited — otherwise it is left out entirely. The sender name itself comes
from the same place: Gemini reads it out of the envelope-scan OCR text
(see "Sender identification" below) when the digest did not name the
sender — there is no directory to match against any more.

## Sender identification (Dec 25, AI-only)

When the digest names no sender, tapping Opt out runs Drive OCR on the
scan and sends the OCR text to Gemini (`identifySenderViaGemini_`):
"Identify the company that sent this piece of physical mail from the OCR
text below. Reply with JSON only: {companyName: ... or null}. If the text
names no company, set companyName to null — never guess." Plain
extraction, no Search grounding — the name is in the text supplied, not
on the web. The identified name is cached with the OCR result (6 hours)
and carried into the opt-out card and the digest-card enrichment, the same
way the old directory match was. A failed identification, or no key set,
leaves the name blank and the card asks the user for it — identification
never blocks the opt-out flow. Identification runs only when the sender is
unnamed; a digest-named sender skips it, so no Gemini call is spent naming
a sender the digest already named.

## How it works

1. On an opt-out card, the lookup runs when the card opens
   — there is no button for it. It runs with the sender name and the
   return address (from OCR or the digest text).
3. Server side, in order:
   a. **Search** — call the Gemini API with Google Search grounding:
      "Find the customer-service or opt-out contact email for [company name]
      [city/state from the return address, if any]. Return the email address
      and the URL of the page it is published on. If no email is published,
      say so — and give the official page for opting out of physical mail
      or postal mailings instead, never an email unsubscribe page."
      Several companies can share a name, so both passes search the name
      together with the full return address, identify the company's official
      website first, and never return an email from a different company
      that happens to share the name — the Saber case (Dec 25, 2026): the
      bare name "Saber" returned info@thesabercompany.com (The Saber
      Company, Netherlands) instead of Saber Healthcare Group
      (saberhealth.com, contact@saberhealth.com); Google's Web Guide got
      it right by searching the name with the return address PO Box 6508,
      Carol Stream, IL 60197. The second pass takes the return address
      too, not just the first pass.
      Model: `gemini-3.5-flash-lite` (already verified working).
   b. **No fetch — label, don't check.** The add-on never fetches the cited
      page or the opt-out page. A versioned deployment can only fetch
      allowlisted URLs, and no allowlist can cover every company's site, so
      the fetch check was removed Dec 24, 2026 (option B). An email Gemini
      returns with a source page is offered labeled "Found by search, not
      checked". An email with no source page is not offered at all.
   c. **Present** — the results land on the opt-out card itself, below
      the return address section: "Found by search, not checked:
      email@example.com", the source page as an "Open Source Page"
      button, and the opt-out page as an "Open Opt-Out Page" button
      when the search found one. Before the draft button it says:
      "Check this address on the company's site first. The draft
      includes your name and home address." One button follows: "Use
      this email" (creates the opt-out draft). There is no "Not right"
      button and no manual "Enter Company Email" section anywhere on
      the card — the add-on only ever drafts to an address the search
      found. Nothing is sent automatically, and nothing is filled in
      without the user confirming.
   d. **Cache** — search results are stored in User Properties keyed by
      normalized sender name, so repeat mailpieces from the same sender do not
      re-query. A saved result is shown again with the same "Found by search,
      not checked" label — an old cached result written when the add-on still
      fetched pages is never treated as a verification. Results expire after
      7 days and re-check themselves automatically on the next tap — there
      is no manual correction any more, so a wrong saved result corrects
      itself within a week. Repeat mailpieces within the week do not
      re-query.

## Second pass (Dec 25)

When the first pass finds nothing at all — no email and no opt-out page —
the lookup tries once more with a differently framed search
(`findGeneralContactEmailViaGemini_`). The first pass asks about stopping
physical mail, so its search looks at opt-out pages, and it can miss a
plain published contact email: the library's questions@wvpl.org lives on
its terms page, not an opt-out page. The second pass asks only for the
company's general contact email, so its search looks at the contact,
terms, and about pages instead. When the company's own site publishes
no email at all, it also accepts a general contact email published on
a reputable third-party page — for example the Better Business Bureau
profile: Capital One's complaints@capitalone.com lives on BBB, not on
capitalone.com. The company's own site is still preferred; the
third-party page is only a fallback when it publishes none. Same
"Found by search, not checked" label and the same source-URL gate as
the first pass, and a second-pass find is cached the same way. It runs
whenever the first pass returned no email — including page-only: a
first-pass opt-out page used to short-circuit it, so Capital One
returning its manage-email-preferences page meant the lookup never even
tried to find an email. A failed second pass keeps whatever the first
pass found. Cost: one extra Gemini call, only for senders the first
pass found no email for.

Both prompts also tell Gemini to check broker/employer contact sheets,
which are often PDF files (Dec 25): UHC's clientserviceoperations@uhc.com
lives only in its broker/employer contact-sheet PDFs, and the search kept
missing it. The line applies to every company search, not just UHC.

The first-pass prompt also rejects email-preferences pages as the opt-out
page (Dec 25): if the only opt-out page found is for managing email
preferences or unsubscribing from emails, optOutPageUrl is null — that is
not a physical-mail opt-out page. Capital One's manage-email-preferences
page was returned as the opt-out page before this line was added.
4. If no email is published (common — many companies only offer a form or a
   phone), the search may return the official opt-out page URL instead. That
   page is shown as an "Open Opt-Out Page" button — never fetched — and the
   card says no published email was found. The manual
   "Enter Company Email" box is never shown — for any company, in any case.
   (The manifest's openLinkUrlPrefixes is just the match-all wildcard
   `"*"`, so any company's page opens as a button.) If no key is set, the
   card says the lookup needs one, with a button to the Email Lookup card
   in the add-on's ⋮ menu.

## The no-fetch rule (the whole point)

The LLM is used to *find* a candidate, never to *vouch* for it. The add-on
never fetches a company page, so the guard against a hallucinated address
is the label and the warning — the user checks the address on the company's
own site before the draft is created. Nothing is ever shown as "verified".
One thing the add-on does check, without fetching: a page is only shown as
a link when it is a well-formed https address Google Search actually cited
(`usableLookupUrl_` — a malformed address, or one the search did not
return, is left out entirely, not shown as plain text either).

## API key — the user's test key is NOT used

The user's existing Gemini API key was set up for test purposes only. It must not
be used for the add-on, and no key is ever hard-coded in Code.gs.

- **Recommended: user supplies their own key (BYOK).** The add-on's ⋮ menu
  ("Email Lookup") gets a settings section where the user pastes a Gemini API key, stored in
  their own User Properties (private to their account, never leaves it except
  in the lookup call itself). The user pays nothing per lookup. Downside: setup
  friction — a user without a key cannot use the feature. The feature is
  optional; the add-on works without it. If no key is set, tapping "Find
  contact email" shows the settings card explaining the key and linking to
  Google AI Studio to get one.
- **Alternative: the user funds a production key.** A separate key created just
  for the add-on, stored in Script Properties (never in code). The user pays for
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
that search results are cached per sender. Effective date bumped. The lookup
is off unless the user sets a key and taps the button.

## Failure modes

- No published email → card says so, offers the opt-out page if the
  search found one, else points to the registries. Phone numbers and
  mailing addresses are never offered as opt-out options; the return
  address is only used to identify the company while searching the web.
- Search or API failure → the error is shown; there is no manual entry — re-tap Opt out to try again.
- Email found but with no source page → not offered.
- No API key set → settings card, not an error.

## Testing plan

- Node tests for the search-only lookup: no fetch to company pages, the
  not-checked label and warning, plain-text page addresses, no links or
  buttons, legacy cached results shown as not checked.
- Live tests against known senders:
  - Capital One → its route is OptOutPrescreen (no published opt-out email). Under the Dec 25 loosened prompt the live lookup may return a published general contact email instead of "none found"; the key negative test is now that the feature must not invent one. Capital One does publish at least one email — complaints@capitalone.com, listed by BBB as Capital One's own complaints contact — and its manage-email-preferences page is not a physical-mail opt-out page, so the lookup must not return it as one. Dec 25 the second pass was fixed to run on page-only too, after the first pass returned that page and never tried to find an email. Dec 25 the second pass also accepts a reputable third-party page (BBB) when the company's own site publishes no email, so a live Capital One lookup should now offer complaints@capitalone.com with the BBB page as its source.
  - Giant Food Stores → `info@giantfoodstores.com` bounces (550 5.4.1 Recipient address rejected, Dec 24, 2026). Under the loosened prompt the lookup may offer it anyway (it is published) — the card's "Found by search, not checked" warning is the guard.
  - UnitedHealthcare → the loosened prompt should return `clientserviceoperations@uhc.com` (published on the broker/employer contact sheet) instead of "none found", and the card should offer a draft to it.
  - Wissahickon Valley Public Library → the first pass found nothing; the second pass should return `questions@wvpl.org` (published on the library's terms page, wvpl.org/about-us/terms) instead of "none found".
  - Community Ambulance Association of Ambler → `support@amblerambulance.org`
    is published in their site footer; the lookup should agree.
- Cache test: a second lookup for the same sender makes no API call.
- Scope test: re-authorize with the 6 scopes and confirm the lookup works
  from the add-on, not just the editor.

**Dec 19, 2026 test note:** the live grounded-search test could not run —
The user's test Gemini key returned HTTP 429 (quota exhausted) on both calls,
so testing stopped there per the rate-limit rules (no retries). The request
shape (`tools: [{google_search: {}}]`, `groundingMetadata.groundingChunks`)
was confirmed from Google's own JS SDK sample instead, and the lookup,
parser, orchestration, and cache were all tested locally with stubbed
responses (26 checks pass). The three live cases above still need running
with the user's own key once the user sets it in the add-on — that is the real test
of the feature.

## What it does NOT do

- Never auto-sends anything; the draft is created only on the user's tap.
- Never shows a looked-up email as verified — every one is labeled
  "Found by search, not checked", and the card warns the user to check it
  on the company's site first.
- Never uses the user's test Gemini key; never hard-codes any key in Code.gs.
- Never stores company data in the code: no directory — the sender name
  and the contact email both come from Gemini at runtime.

## Open decisions (the user's)

1. BYOK (recommended) or user-funded production key? — **Built BYOK-first
   Dec 19, 2026** (user key from User Properties; Script Properties fallback
   exists if a production key is ever set). The user tapped "Build it now" after
   the BYOK recommendation.
2. Build it now, or hold it until after the Marketplace resubmission (adding
   the scope now delays the verification retry; adding it later means a
   second verification round)? — **Build now (Dec 19, 2026).** Consequence:
   the OAuth verification retry should now happen with **6 scopes** — add
   `script.external_request` to the consent screen Data Access and the
   Marketplace SDK App Configuration first, then retry verification
   (the ~Dec 19, 7:30 PM ET retry should wait for the scope to be added).
