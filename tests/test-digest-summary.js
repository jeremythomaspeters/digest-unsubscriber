// "Summarize today's mail": one Gemini vision call over the digest's
// envelope scans (the Home Assistant Mail-and-Packages grid-image idea,
// as multiple image parts in one call — Apps Script has no image
// library to build a literal PNG grid). The summary is cached for 6
// hours per message, mirroring the OCR cache.
// Run with: node tests/test-digest-summary.js
const h = require('./harness');
const { check, finish, allWidgets, allText, findButton } = h;
const { stubs } = h;

function scanAttachment(filename, bytes) {
  return {
    getName: () => filename,
    getBytes: () => bytes,
    getContentType: () => 'image/jpeg',
  };
}

// The sample digest's two real scans: First National Bank and the
// unnamed second scan. Bytes are distinct so each image part can be
// told apart in the Gemini payload ([1,2,3] -> 'AQID', [4,5,6] -> 'BAUG').
const SCAN_A = '940011223344-066.jpg';
const SCAN_B = '778899001122-058.jpg';
stubs.fakeMessage = {
  getAttachments: () => [
    scanAttachment(SCAN_A, [1, 2, 3]),
    scanAttachment(SCAN_B, [4, 5, 6]),
  ],
};
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.summaryReply = 'Mail from First National Bank and one unnamed sender.';

const digest = h.testParseDigestHtml(h.getSampleDigestHtml_());
const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });

// --- The button on the digest card ---
const summaryButton = findButton(card, 'handleSummarizeMailClick');
check('digest card has a Summarize today\'s mail button',
  !!summaryButton && summaryButton.text === "Summarize today's mail");
check('button carries the message id and both scan filenames',
  !!summaryButton &&
  summaryButton.onClickAction.parameters.messageId === 'msg-1' &&
  summaryButton.onClickAction.parameters.scanFilenames === SCAN_A + ',' + SCAN_B);

// An ads-only digest has no real scan, so no button.
const adsOnly = {
  counts: { mailpieces: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'USPS Postal Store', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
};
const adsCard = h.buildDigestCard_(adsOnly, { messageId: 'msg-ads', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('ads-only digest has no summarize button', !findButton(adsCard, 'handleSummarizeMailClick'));

// --- One tap: exactly one Gemini call with both scans ---
stubs.geminiCalls = 0;
const optionsBefore = stubs.urlFetchOptions.length;
const response = h.handleSummarizeMailClick({
  parameters: { messageId: 'msg-1', scanFilenames: SCAN_A + ',' + SCAN_B },
});
check('one tap makes exactly one Gemini call', stubs.geminiCalls === 1);
const payload = JSON.parse(stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1].payload);
const parts = payload.contents[0].parts;
check('the call carries the prompt plus one image part per scan', parts.length === 3);
check('the prompt asks for senders, recipients, and one short line per piece',
  parts[0].text.indexOf('These are incoming mail envelopes.') !== -1 &&
  parts[0].text.indexOf('Identify the sender and recipient') !== -1 &&
  parts[0].text.indexOf('about 100 characters per piece') !== -1);
check('first image part is the first scan, base64-encoded',
  parts[1].inline_data &&
  parts[1].inline_data.mime_type === 'image/jpeg' &&
  parts[1].inline_data.data === 'AQID');
check('second image part is the second scan, base64-encoded',
  parts[2].inline_data &&
  parts[2].inline_data.mime_type === 'image/jpeg' &&
  parts[2].inline_data.data === 'BAUG');
check('the call is not a Search-grounded lookup',
  !payload.tools);
check('the summary card shows the returned text',
  !!response.navigation.pushed &&
  allText(response.navigation.pushed).indexOf('Mail from First National Bank') !== -1);
check('the summary card has a Back to digest button',
  !!findButton(response.navigation.pushed, 'handleBackToDigest'));

// The summary is cached for 6 hours under the message id.
const cachedRaw = stubs.userCache.get('DU_SUMMARY_msg-1');
check('the summary is cached under DU_SUMMARY_<messageId>',
  !!cachedRaw && JSON.parse(cachedRaw).summary === 'Mail from First National Bank and one unnamed sender.');
const cachePut = stubs.userCache._puts.find((p) => p.key === 'DU_SUMMARY_msg-1');
check('the cache entry expires after 6 hours', !!cachePut && cachePut.ttl === 21600);

// --- A repeat tap reuses the cache: no second Gemini call ---
stubs.geminiCalls = 0;
const cachedResponse = h.handleSummarizeMailClick({
  parameters: { messageId: 'msg-1', scanFilenames: SCAN_A + ',' + SCAN_B },
});
check('a cached summary makes no second Gemini call', stubs.geminiCalls === 0);
check('the cached summary still shows on the card',
  allText(cachedResponse.navigation.pushed).indexOf('Mail from First National Bank') !== -1);

// --- No key: the key notice, no call ---
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.geminiCalls = 0;
const noKeyResponse = h.handleSummarizeMailClick({
  parameters: { messageId: 'msg-nokey', scanFilenames: SCAN_A + ',' + SCAN_B },
});
check('no key makes no Gemini call', stubs.geminiCalls === 0);
check('no key shows the add-your-key notice',
  allText(noKeyResponse.navigation.pushed).indexOf('needs your own Gemini API key') !== -1);
check('no key card offers the Email Lookup card',
  !!findButton(noKeyResponse.navigation.pushed, 'handleOpenLookupCard'));
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// --- A scan with no matching attachment is skipped silently ---
stubs.fakeMessage = {
  getAttachments: () => [scanAttachment(SCAN_A, [1, 2, 3])],
};
stubs.geminiCalls = 0;
h.handleSummarizeMailClick({
  parameters: { messageId: 'msg-partial', scanFilenames: SCAN_A + ',' + SCAN_B },
});
const partialPayload = JSON.parse(stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1].payload);
check('a missing attachment is skipped: one call, one image part',
  stubs.geminiCalls === 1 && partialPayload.contents[0].parts.length === 2 &&
  partialPayload.contents[0].parts[1].inline_data.data === 'AQID');

// --- No scans at all: a note, no call ---
stubs.fakeMessage = {
  getAttachments: () => [scanAttachment('other-999.jpg', [9, 9, 9])],
};
stubs.geminiCalls = 0;
const noScansResponse = h.handleSummarizeMailClick({
  parameters: { messageId: 'msg-noscans', scanFilenames: SCAN_A + ',' + SCAN_B },
});
check('no matching scans makes no Gemini call', stubs.geminiCalls === 0);
check('no matching scans shows the no-scans note',
  allText(noScansResponse.navigation.pushed).indexOf('No envelope scans to summarize') !== -1);

// --- Back to digest pops the summary card ---
const backResponse = h.handleBackToDigest({});
check('Back to digest pops the summary card', backResponse.navigation.popped === true);

finish('summarize today\'s mail');
