// Fixes 4 & 5 — the mail-class check runs on OCR text, and OCR results
// live in CacheService (6-hour expiry) instead of UserProperties
// indefinitely. OCR runs inside the Opt out tap, so these checks drive
// handleOptOutClick and read the opt-out card.
//
// Run with: node tests/test-fix4-5-ocr-cache-junk.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

function fakeDigestMessage() {
  return {
    getAttachments: () => [
      { getName: () => '778899001122-058.jpg', copyBlob: () => ({}) },
      { getName: () => '998877665544-012.jpg', copyBlob: () => ({}) },
    ],
  };
}
stubs.fakeMessage = fakeDigestMessage();
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('VALPAK') !== -1) return { companyName: 'Valpak' };
  return null;
};

function optOutCard(ocrText, scanFilename) {
  stubs.ocrText = ocrText;
  stubs.driveCreateCalls = 0;
  return h.handleOptOutClick({
    parameters: { messageId: 'msg-1', scanFilename: scanFilename || '778899001122-058.jpg', senderName: 'Envelope Scan #2', hasExplicitSender: 'false', isRealScan: 'true' },
  }).navigation.pushed;
}

// Fix 4: "or Current Resident" and PRST STD printed on the envelope are
// caught by the mail-class check on the OCR text. The Current Resident
// note lives on the Registries card now — the opt-out card carries no
// heads-up about it, and the PRST STD piece is labelled USPS Marketing Mail.
let card = optOutCard('VALPAK\n8605 Largo Lakes Dr\nLargo, FL 33773\nor Current Resident\nPRST STD');
let text = allText(card);
check('opt-out card carries no Current Resident heads-up', text.indexOf('or Current Resident') === -1);
check('opt-out card still offers the Valpak match', card.header && card.header.title === 'Opt Out: Valpak');

card = optOutCard('First National Bank\nP.O. Box 1500, Wilmington, DE 19899\nPRESORTED FIRST-CLASS', '998877665544-012.jpg');
text = allText(card);
check('opt-out card shows no Current Resident note for Presorted First-Class', text.indexOf('or Current Resident') === -1);

// The OCR return address carries into the opt-out flow.
card = optOutCard('VALPAK\n8605 Largo Lakes Dr\nLargo, FL 33773');
text = allText(card);
check('opt-out card shows the OCR return address', text.indexOf('8605 Largo Lakes Dr') !== -1);
check('opt-out from an AI-identified sender uses the identified name', card.header && card.header.title === 'Opt Out: Valpak');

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

// The digest card picks up the cached OCR mail-class flags too.
stubs.userCache._store.set(cacheKey, JSON.stringify({
  text: 'JUNK MAILER\nor Current Resident\nPRST STD',
  returnAddress: '',
  matchedSender: '',
  isJunk: true, isCurrentResident: true, isPrstStd: true, junkReasons: ['USPS Marketing Mail'],
}));
const digest = h.testParseDigestHtml();
const digestCard = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('digest card shows the USPS Marketing Mail label from the cached OCR',
  allText(digestCard).indexOf('USPS Marketing Mail.') !== -1 &&
  allText(digestCard).indexOf('JUNK') === -1);
check('digest card carries no Current Resident note',
  allText(digestCard).indexOf('or Current Resident') === -1 &&
  allText(digestCard).indexOf('can be opted out of through the national registries') === -1);

// A piece addressed only to "or Current Resident", with no marketing
// or nonprofit indicia, has no label reason left — it shows no label
// line at all. Its scan filename is one with no seeded OCR cache: the
// earlier seed for 778899001122-058.jpg carries a PRST STD class, and
// the OCR text is the truth about that envelope.
const crOnlyDigest = {
  counts: { mailpieces: 1 },
  mailpieces: [{
    senderName: 'Some Mailer', isRealScan: true, hasExplicitSender: true,
    scanFilename: '999999999999-036.jpg', imageDataUrl: '', returnAddress: '',
    isJunk: false, isCurrentResident: true, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
  }],
};
const crCard = h.buildDigestCard_(crOnlyDigest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('a Current-Resident-only piece shows no label line and no note',
  allText(crCard).indexOf('or Current Resident') === -1 &&
  allText(crCard).indexOf('USPS Marketing Mail') === -1 &&
  allText(crCard).indexOf('Nonprofit') === -1 &&
  allText(crCard).indexOf('JUNK') === -1);

finish('fixes 4 & 5 (OCR junk check, OCR cache)');
