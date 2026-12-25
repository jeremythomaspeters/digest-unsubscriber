# OCR upgrade for Digest Unsubscriber — return address from envelope scans

Folded into the resubmission Dec 16, 2026, at the user's decision — the
code below is now in Code.gs (and pushed to GitHub), the `drive.file`
scope is in appsscript.json, and the Privacy Policy carries the OCR line.
The resubmission scope list is now 5 scopes, not 4 (see
marketplace-rejection-fixes.md). The test plan at the bottom is still the
next step before relying on it in Gmail.

## The idea in one line

The add-on already has the real envelope scan as a Gmail attachment. Run
that image through Google Drive OCR and pull the return address out of the
text — the one thing the digest HTML almost never gives you. Your own data,
no USPS systems, no outside server.

## Why this one, and why on demand

- The parser test (Dec 15) showed the gap exactly: the bank-statement scan
  was parsed as a real scan, but its return address came from the HTML slice
  next to it, not from the envelope itself. The last scan in that test picked
  up the bank's return address by mistake. OCR reads the address off the
  envelope in the scan, instead of guessing from nearby text.
- Do **not** OCR every scan when the digest opens. Drive conversion takes
  several seconds per image, and a Gmail add-on action can time out. OCR
  one scan, only when the user taps Opt out on that scan.
- Cache the result (see below), so reopening the same digest is instant.
  Dec 25, 2026: the sender name now comes from Gemini reading the OCR
  text (`identifySenderViaGemini_`), not from a hardcoded alias list —
  the directory is deleted. A cached OCR result with no sender name is
  identified on the next Opt out tap (one Gemini call, then cached).
  The Opt out tap also runs OCR when the sender name is unknown even if
  the return address is already known: the name is printed on the
  envelope too.

## How it works (verified against Google's docs, Dec 16)

1. Enable the Advanced Drive service (v3 — what the editor adds today).
2. Upload the scan blob to Drive as a temporary Google Doc. Drive runs OCR
   during the conversion — there is no separate OCR call in v3.
3. Read the Doc back as plain text through the Drive export endpoint
   with `UrlFetchApp` (see `readOcrDocText_`), then trash the temp Doc
   immediately.
4. Run the existing return-address regex over the OCR text (same pattern
   `extractReturnAddress_` already uses), and show the text + the address
   found, so the user can check it before trusting it. OCR misreads digits
   on crumpled / dark / angled envelopes — never silently use the address.

No `DocumentApp` call is used on purpose: opening the temp Doc that way
would pull in the `documents` scope, which is Sensitive. The read
originally used `Drive.Files.export`, but that call fails in the Advanced
Drive service with "Export requires alt=media", and the Advanced Service
has no way to send alt=media on that call (confirmed in real Gmail Dec
24, 2026, on a Capital One scan — after the Drive API itself was enabled,
so the failure was the call, not the setup). The read therefore goes
through the Drive export endpoint with `UrlFetchApp`, using the script's
own OAuth token; that call is already covered by the
`script.external_request` scope (declared for the email lookup), so no
new scope is needed.

## Scope cost — read this before adding it

- New scope: `https://www.googleapis.com/auth/drive.file`
  ("See, edit, create, and delete only the specific Google Drive files you
  use with this app"). Google classifies `drive.file` as **non-sensitive**,
  per-file only — it does not give the add-on access to the rest of Drive.
  Do **not** use the full `drive` scope: that one is Restricted.
- **Folded into the resubmission Dec 16, 2026, at the user's decision.**
  The resubmission scope list is now 5 scopes (the 4 Gmail scopes plus
  `drive.file`). Review started Dec 16 for app 10422114137 ("Informed
  Unsubscriber") and ended the same day in rejection — the Gmail scopes
  were never added to the Marketplace SDK or consent screen, and
  publishing status is still Testing (see
  marketplace-rejection-fixes.md). The Privacy Policy already carries
  the OCR line, and the scope lists in the reply draft and the
  rejection-fixes doc are updated.

## Code — now in Code.gs (applied Dec 16, 2026)

```javascript
// Requires: Advanced Drive service v3 enabled (Services + -> Drive API),
// and "https://www.googleapis.com/auth/drive.file" in appsscript.json.

/**
 * OCRs one envelope-scan attachment and returns its text.
 * Uploads the image to the user's own Drive as a temporary Google Doc,
 * reads it back as plain text, then trashes the temp Doc.
 * Nothing leaves Google, and no third-party service is involved.
 *
 * @param {Blob} imageBlob The scan image blob (JPEG/PNG from the digest).
 * @return {string} OCR text, or '' if conversion produced nothing.
 */
function ocrScanImage_(imageBlob) {
  if (!imageBlob) return '';
  var created = null;
  try {
    created = Drive.Files.create(
      { name: 'digest-unsubscriber-ocr', mimeType: 'application/vnd.google-apps.document' },
      imageBlob,
      { ocrLanguage: 'en', fields: 'id' }
    );
    if (!created || !created.id) return '';
    return readOcrDocText_(created.id);
  } catch (err) {
    Logger.log('OCR failed: ' + err);
    return '';
  } finally {
    if (created && created.id) {
      try { Drive.Files.remove(created.id); } catch (e) { /* temp Doc already gone */ }
    }
  }
}

function readOcrDocText_(fileId) {
  var response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + fileId +
      '/export?mimeType=text/plain&alt=media',
    {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() !== 200) {
    throw new Error('Drive export failed: HTTP ' + response.getResponseCode());
  }
  return response.getContentText() || '';
}

/**
 * Finds one scan attachment in the open digest by filename and OCRs it.
 * Result is cached in UserProperties keyed by message + filename, so a
 * second tap / reopen does not re-run the (slow) conversion.
 *
 * @param {string} messageId
 * @param {string} scanFilename e.g. "2119620060-036.jpg"
 * @return {{text: string, returnAddress: string, fromCache: boolean}}
 */
function ocrScanByFilename_(messageId, scanFilename) {
  var cacheKey = 'DU_OCR_' + messageId + '_' + String(scanFilename || '').toLowerCase();
  var props = PropertiesService.getUserProperties();
  var cached = props.getProperty(cacheKey);
  if (cached) {
    try {
      var parsed = JSON.parse(cached);
      parsed.fromCache = true;
      return parsed;
    } catch (err) { /* fall through and re-run */ }
  }

  var result = { text: '', returnAddress: '', fromCache: false };
  var message = GmailApp.getMessageById(messageId);
  var attachments = message.getAttachments({ includeInlineImages: true, includeAttachments: true }) || [];
  for (var i = 0; i < attachments.length; i++) {
    if (String(attachments[i].getName() || '').toLowerCase() === String(scanFilename || '').toLowerCase()) {
      result.text = ocrScanImage_(attachments[i].getBlob());
      break;
    }
  }
  // Reuse the parser's own address pattern on the OCR text.
  result.returnAddress = extractReturnAddress_('', result.text);
  props.setProperty(cacheKey, JSON.stringify({ text: result.text, returnAddress: result.returnAddress }));
  return result;
}
```

### Wiring — folded into Opt out (Dec 24, 2026)

There used to be a second button, "Read return address from scan", with
its own handler showing the raw OCR text on a card. the user asked for one
choice instead, so the OCR now runs inside `handleOptOutClick`: for a
real scan with no `returnAddress` yet, tapping Opt out first calls
`ocrScanByFilename_` (cached for 6 hours) and opens the opt-out card
with the address already filled in, and with the OCR-matched sender
name when the digest named none. The Opt out button carries the scan
filename so the handler can find the attachment:

```javascript
// In buildDigestCard_, the Opt out button parameters include:
scanFilename: String(piece.scanFilename || '')
```

```javascript
// In handleOptOutClick, before building the opt-out card:
if (nextParams.isRealScan === 'true' && !nextParams.returnAddress &&
    nextParams.messageId && nextParams.scanFilename) {
  // ... set the Gmail access token, then:
  const ocr = ocrScanByFilename_(nextParams.messageId, nextParams.scanFilename);
  if (ocr.text) {
    if (ocr.returnAddress) nextParams.returnAddress = ocr.returnAddress;
    if (ocr.isJunk) { /* junk flags carry over */ }
    if (nextParams.hasExplicitSender !== 'true' && ocr.matchedSender) {
      nextParams.senderName = ocr.matchedSender;
      nextParams.hasExplicitSender = 'true';
      nextParams.senderFromOcr = 'true';
    }
  } else if (ocr.error) {
    nextParams.ocrError = ocr.error; // noted on the opt-out card, below
  }
}
```

OCR is skipped when the digest already gave a return address — there is
nothing left to read — and a failed OCR just means the card opens
without the address, as before. The failure is not silent: the opt-out
card shows "Couldn't read the return address off the scan" plus the
error, and the setup advice is conditional — it only blames the Drive
API setup when the error actually says the API is disabled or not
enabled, and suggests re-authorizing for a permissions error. The old
`handleOcrScanClick` handler and its OCR result card are deleted.

### appsscript.json changes (applied Dec 16, 2026)

```json
"dependencies": {
  "enabledAdvancedServices": [
    { "userSymbol": "Drive", "version": "v3", "serviceId": "drive" }
  ]
},
"oauthScopes": [
  "https://www.googleapis.com/auth/gmail.addons.execute",
  "https://www.googleapis.com/auth/gmail.addons.current.message.readonly",
  "https://www.googleapis.com/auth/gmail.addons.current.action.compose",
  "https://www.googleapis.com/auth/script.storage",
  "https://www.googleapis.com/auth/drive.file"
]
```

### Privacy Policy — added to PRIVACY.md Dec 16, 2026; reworded Dec 24, 2026 for the Opt-out merge

> Optional scan OCR: when you tap Opt out on a real envelope scan with
> no return address in the digest text, the add-on first reads the
> address off the envelope image: the image is uploaded to your own
> Google Drive as a temporary Google Doc, read as text, and then
> deleted. The address found is shown to you on the opt-out card so you
> can check it before trusting it. The image is never sent to any
> third-party service.

## Test plan (before wiring it into the card)

1. In the Apps Script IDE, enable Drive API (Services +), add the
   `drive.file` scope, paste only `ocrScanImage_` + a small test runner.
2. Run it on a real scan from a recent digest — e.g. the bank-statement
   scan from the Dec 15 parser test — and log the OCR text. Check:
   does the return-address regex find the address, and are ZIP / PO Box
   digits right?
3. Try a second, worse scan (dark / angled) to see the failure mode.
   If the text is garbage, the card must say so, not guess.
4. Only then add the button + handler, and test in Gmail on a live digest.

## What was deliberately not built

- **Campaign-image link following** (idea #2 from this morning): resolving
  the sender's target URL and hunting for an opt-out link needs
  `script.external_request` — another new scope, plus fetching arbitrary
  sender pages. Worth doing later, separate from OCR.
- **Intelligent Mail barcode / MID lookup** (idea #3): the barcode does
  encode the Mailer ID, but there is no public MID-to-mailer directory,
  so it pins the sender no better than the display name already does.
- **The portal's private API** (idea #4): skip — needs a USPS login
  session, breaks on portal changes, and automated access is against
  their terms. The digest already has the same mailpieces.
