# Review — Digest Unsubscriber (AI Studio output, Dec 14, 2026)

> **Dec 15 update:** the user pasted a regenerated version of the code (same
> logic, but `buildHomepageCard_` / `buildNonDigestCard_` in place of the
> earlier `buildWrongMessageCard_`). The same three fixes below were applied
> to that version, and `Code.gs` in this folder is now that version, fixed.
> Syntax-checked with node.

AI Studio's three files, reviewed against the prompt and against the verified
Informed Delivery digest format. Fixed copies live in this folder
(`Code.gs`, `appsscript.json`, `README.md`); the original uploads are untouched
in `~/workspace/user/files/ai_studio_code*`.

## Verdict

Solid and faithful to the prompt. The parser implements exactly the rules
established from the real digests, the manifest and scopes are correct, and it
never sends mail silently, never calls an external service, and never offers to
unsubscribe from USPS itself. The three bugs below are fixed in `Code.gs`.

## What checked out

- **Manifest (`appsscript.json`)** — correct scopes
  (`gmail.addons.execute`, `gmail.addons.current.message.readonly`,
  `gmail.addons.current.action.compose`, `script.storage`); unconditional
  contextual trigger with in-code digest gating is the right pattern;
  `openLinkUrlPrefixes` covers every domain the add-on links to.
- **Parser rules match the real digest format exactly** — sender from the
  `FROM:` / `campaign-from-span-id` heading; packages from
  `pra-shipper-name-id` / `pra-tracking-number-id`; counts from
  `total-mailpieces` / `total-packages`; real scans are `<serial>-0NN.jpg`
  (keep), ads are `mailer-<id>.jpg` / `content-<id>.jpg` (drop), never keying
  on the `-068` suffix. Junk rules (Current Resident, PRST STD, First-Class
  excluded) are applied in code, not by model judgment.
- **Scan images in cards work.** I suspected `data:` URIs wouldn't render in
  CardService images; Google's own docs for `Image.setImageUrl` say the URL
  "can either be a publicly accessible URL or a base64 encoded image string,"
  with the exact `data:image/jpeg;base64,…` example. The 1.2 MB guard in the
  code is reasonable.
- **Directory contacts verified live:**
  - Uline `customer.service@uline.com` — on uline.com itself; Uline confirms
    it removes people from mailing lists via that address. HQ address
    (12575 Uline Dr, Pleasant Prairie, WI 53158) also confirmed.
  - Valpak `valpak.com/remove-address` — real unsubscribe form, live.
  - Spectrum `spectrum.com/policies/your-privacy-rights-opt-out.html` — real
    page with a Do Not Mail section (60 days); phone 833-845-3726 confirmed
    on the page.
  - AARP `member@aarp.org` — real and published on aarp.org, but it is for
    info-sharing opt-outs; AARP's main member contact is phone
    1-888-687-2277 or the web form. The draft-to-email path may not reach the
    mail-removal team.
  - OptOutPrescreen phone 1-888-567-8688 — confirmed (1-888-5-OPT-OUT).
  - DMAchoice mail-in address (PO Box 900, Cos Cob, CT 06807) — confirmed;
    10-year registration, nominal fee.
- **Test fixture** (`getSampleDigestHtml_`) is realistic and exercises the
  scan/campaign/junk rules.
- **README** setup and Marketplace publishing steps are accurate.

## Bugs found and fixed in Code.gs

1. **Save/Valassis link was dead (404).**
   `https://www.save.com/mailing/delivery-options` does not exist (confirmed
   by fetch). The live opt-out is `https://www.save.com/delivery-options`
   (address-only form, no CAPTCHA; lasts 5 years, then must be renewed; up to
   6 weeks to stop). Fixed the URL and notes. Phone 1-800-345-8048 confirmed.
2. **DMAchoice email was the wrong inbox.** `ethics@ana.net` is real but it
   is the ANA ethics-complaints inbox, not an opt-out channel — emailing a
   removal request there would go nowhere. Removed the email from the entry
   (card now falls back to the web form + mail-in address, which are the real
   channels) and noted the distinction.
3. **Alias matching was substring-based — false positives.** `lookupKnownSender_`
   used `key.indexOf(alias)`, so alias `ana` matched any sender containing
   "ana" (`banner`, `Canada`, …) and `save` matched `save the children`.
   Now matches aliases on word boundaries.

## Still unverified — check before mailing a letter

The printable-letter path depends on these mailing addresses, which I did not
confirm in this pass (plausible but unchecked): AARP Membership Center
(3200 E. Carson St, Lakewood, CA 90712); CatalogChoice c/o Story of Stuff
(1442 Walnut St #272, Berkeley, CA 94709); Valpak (8605 Largo Lakes Dr, Largo,
FL 33773); Spectrum (400 Washington Blvd, Stamford, CT 06902 — Charter's HQ is
400 Atlantic St, so this one is the most doubtful); Save/Valassis
(19975 Victor Parkway, Livonia, MI 48152). When in doubt the letter falls back
to the return address printed on the envelope itself, which is the more
reliable source.

## How to use these files

Paste `Code.gs` and `appsscript.json` into a new Apps Script project per the
README, then Deploy > Test deployments in Gmail. The `runSampleDigestTest`
function verifies parsing without touching any real message.
