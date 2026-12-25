// OCR export fix — Drive.Files.export fails in the Advanced Drive
// service with "Export requires alt=media", so the OCR read now goes
// through the Drive export endpoint with UrlFetchApp (see
// readOcrDocText_). The setup advice for a failed OCR is also
// conditional now: it only claims the Drive API is not enabled when the
// error actually says so. OCR runs inside the Opt out tap, so these
// checks drive handleOptOutClick and read the opt-out card.
//
// Run with: node tests/test-ocr-export-fix.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

const EXPORT_URL = 'https://www.googleapis.com/drive/v3/files/doc-1/export?mimeType=text/plain&alt=media';

function fakeDigestMessage() {
  return {
    getAttachments: () => [
      { getName: () => '2124340221-036.jpg', copyBlob: () => ({}) },
    ],
  };
}
stubs.fakeMessage = fakeDigestMessage();

// A fresh messageId per case: ocrScanByFilename_ caches by messageId, so
// reusing one would return the first case's cached result.
stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = { companyName: 'Capital One' };
function ocrCard(messageId) {
  return h.handleOptOutClick({
    parameters: { messageId, scanFilename: '2124340221-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true' },
  }).navigation.pushed;
}

// Files.export must not be called at all: it is the call that throws
// "Export requires alt=media" in the Advanced Drive service.
global.Drive.Files.export = () => { throw new Error('Files.export must not be called'); };

stubs.ocrText = 'Capital One\nP.O. Box 85149\nRichmond, VA 23295-0001\nApply by 01/07/27';
stubs.urlPages.delete(EXPORT_URL);
let card = ocrCard('msg-1');
let text = allText(card);
check('opt-out card uses the AI-identified sender name', card.header && card.header.title === 'Opt Out: Capital One');
check('opt-out card shows the OCR return address', text.indexOf('P.O. Box 85149') !== -1);

const exportCall = stubs.urlFetchCalls.find((u) => u.indexOf('/export') !== -1);
check('OCR read fetches the Drive export endpoint', !!exportCall);
check('export URL carries alt=media', !!exportCall && exportCall.indexOf('alt=media') !== -1);
check('export URL asks for plain text', !!exportCall && exportCall.indexOf('mimeType=text/plain') !== -1);
const exportOpts = stubs.urlFetchOptions[stubs.urlFetchCalls.indexOf(exportCall)];
check('export fetch sends a Bearer token',
  !!exportOpts && !!exportOpts.headers && exportOpts.headers.Authorization === 'Bearer fake-token');

// A non-200 export is reported as an error, and the temp Doc is still removed.
stubs.urlPages.set(EXPORT_URL, { code: 403, text: 'Export requires alt=media to download the exported content.' });
stubs.driveRemoveCalls = 0;
const failed = h.ocrScanByFilename_('msg-2', '2124340221-036.jpg');
check('failed export returns an error, not empty text', !!failed.error && failed.error.indexOf('HTTP 403') !== -1);
check('failed export still removes the temp Doc', stubs.driveRemoveCalls === 1);
stubs.urlPages.delete(EXPORT_URL);

// Error note: an API-disabled error gets the enable-API advice...
stubs.driveCreateError = 'GoogleJsonResponseException: API call to drive.files.create failed with error: Google Drive API has not been used in project 10422114137 before or it is disabled.';
card = ocrCard('msg-3');
text = allText(card);
check('API-disabled error shows the enable-API advice', text.indexOf('Drive API is not enabled') !== -1);
stubs.driveCreateError = null;

// ...but an export failure does not, because the API answered fine.
stubs.urlPages.set(EXPORT_URL, { code: 403, text: 'Export requires alt=media to download the exported content.' });
card = ocrCard('msg-4');
text = allText(card);
check('export error is noted on the opt-out card', text.indexOf("Couldn't read the return address off the scan") !== -1);
check('export error does not blame the Drive API setup', text.indexOf('Drive API is not enabled') === -1);
stubs.urlPages.delete(EXPORT_URL);

finish('OCR export fix (UrlFetchApp read, conditional error advice)');
