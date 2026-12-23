// Fixes 4 & 5 — the junk-mail check runs on OCR text, and OCR results
// live in CacheService (6-hour expiry) instead of UserProperties
// indefinitely.
//
// Run with: node tests/test-fix4-5-ocr-cache-junk.js
const h = require('./harness');
const { check, finish, allWidgets, allText, findButton, stubs } = h;

function fakeDigestMessage() {
  return {
    getAttachments: () => [
      { getName: () => '778899001122-058.jpg', copyBlob: () => ({}) },
      { getName: () => '998877665544-012.jpg', copyBlob: () => ({}) },
    ],
  };
}
stubs.fakeMessage = fakeDigestMessage();

function ocrCard(ocrText, scanFilename) {
  stubs.ocrText = ocrText;
  stubs.driveCreateCalls = 0;
  return h.handleOcrScanClick({
    parameters: { messageId: 'msg-1', scanFilename: scanFilename || '778899001122-058.jpg', senderName: 'Envelope Scan #2' },
  }).navigation.pushed;
}

// Fix 4: "or Current Resident" and PRST STD printed on the envelope are
// caught by the junk check on the OCR text.
let card = ocrCard('VALPAK\n8605 Largo Lakes Dr\nLargo, FL 33773\nor Current Resident\nPRST STD');
let text = allText(card);
check('OCR card badges JUNK for Current Resident + PRST STD', text.indexOf('JUNK') !== -1);
check('OCR card names the Current Resident reason', text.indexOf('or Current Resident') !== -1);
check('OCR card still offers the Valpak match', text.indexOf('Valpak') !== -1);

card = ocrCard('First National Bank\nP.O. Box 1500, Wilmington, DE 19899\nPRESORTED FIRST-CLASS', '998877665544-012.jpg');
text = allText(card);
check('OCR card does not badge Presorted First-Class as junk', text.indexOf('JUNK') === -1);

// The OCR return address carries into the opt-out flow.
card = ocrCard('VALPAK\n8605 Largo Lakes Dr\nLargo, FL 33773');
const optOutBtn = findButton(card, 'handleOptOutClick');
check('OCR card offers Opt Out Using This Return Address', !!optOutBtn);
check('opt-out carries the OCR return address',
  optOutBtn && optOutBtn.onClickAction.parameters.returnAddress.indexOf('8605 Largo Lakes Dr') !== -1);
check('opt-out from an OCR match uses the matched name',
  optOutBtn && optOutBtn.onClickAction.parameters.senderName === 'Valpak');

// Fix 5: the OCR result is cached in CacheService with a 6-hour TTL,
// not in UserProperties.
const cacheKey = 'DU_OCR_msg-1_778899001122-058.jpg';
check('OCR result is stored in the user cache', stubs.userCache._store.has(cacheKey));
const put = stubs.userCache._puts.find((p) => p.key === cacheKey);
check('OCR cache entry has the 6-hour TTL', put && put.ttl === 21600);
check('OCR result is not stored in UserProperties',
  ![...stubs.userProps._store.keys()].some((k) => k.indexOf('DU_OCR_') === 0));

// A second OCR tap reuses the cache instead of calling Drive again.
stubs.driveCreateCalls = 0;
const second = h.ocrScanByFilename_('msg-1', '778899001122-058.jpg');
check('second OCR tap comes from cache', second.fromCache === true);
check('second OCR tap makes no Drive call', stubs.driveCreateCalls === 0);
check('cached OCR result keeps the matched sender', second.matchedSender === 'Valpak');
check('cached OCR result keeps the return address',
  second.returnAddress.indexOf('8605 Largo Lakes Dr') !== -1);

// The digest card picks up the cached OCR junk flags too.
stubs.userCache._store.set(cacheKey, JSON.stringify({
  text: 'JUNK MAILER\nor Current Resident\nPRST STD',
  returnAddress: '',
  matchedSender: '',
  isJunk: true, isCurrentResident: true, isPrstStd: true, junkReasons: ['Addressed to "or Current Resident"'],
}));
const digest = h.testParseDigestHtml();
const digestCard = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('digest card shows the OCR-found JUNK badge',
  allText(digestCard).indexOf('JUNK') !== -1 &&
  allText(digestCard).indexOf('or Current Resident') !== -1);

finish('fixes 4 & 5 (OCR junk check, OCR cache)');
