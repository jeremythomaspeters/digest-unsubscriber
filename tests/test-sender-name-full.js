// A sender name Gemini or the envelope print shortened: the Aug 20,
// 2026 digest (message id 1a01f658e2c85e1b, scan 1014418831-036.jpg)
// shows its Navy Federal Credit Union mailpiece as just "Navy
// Federal". The digest HTML names no sender at all (no "navy" text
// in it), so the name came from the scan: Gemini returned "NAVY
// FEDERAL" live (verified Dec 27, 2026 against the exact prompt and
// OCR text), and the return-address fallback reads only the one
// line above "PO Box 3000" — "NAVY FEDERAL" — because Drive OCR
// put "Credit Union" on the city line ("Credit Union Merrifield,
// VA 22119-3000"). The full name is printed on the envelope
// anyway, in the postage indicia ("FIRST CLASS MAIL U.S. POSTAGE
// PAID NAVY FEDERAL CREDIT UNION"), so a shortened name grows
// back from the OCR text instead of staying short.
// Run with: node tests/test-sender-name-full.js
const h = require('./harness');
const { check, finish, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// Drive OCR's exact text for the Aug 20 Navy Federal scan
// (1014418831-036.jpg).
const NAVY_FEDERAL_OCR = [
  'NAVY FEDERAL',
  'PO Box 3000',
  'Credit Union Merrifield, VA 22119-3000',
  'ELECTRONIC SERVICE REQUESTED',
  'E-2025 (5-24)',
  'JEREMY PETERS',
  '352 VALLEY BROOK RD APT C4 AMBLER PA 19002',
  '017 CBEBAP1 19002',
  'PRE-SORTED',
  'FIRST CLASS MAIL U.S. POSTAGE PAID NAVY FEDERAL CREDIT UNION',
].join('\n');

// Drive OCR's exact text for the Aug 20 PennDOT scan
// (1014406225-036.jpg) — the name is already full there.
const PENNDOT_OCR = [
  'ENDL-108 (5-25)',
  'Pennsylvania',
  'Department of Transportation',
  'www.pa.goldm',
  'Bureau of Driver Licensing',
  'Harrisburg, PA 17104-2516',
  'PRESORTED FIRST CLASS MAIL.',
  'US POSTAGE PAID',
  'PENNDOT',
  'JEREMY THOMAS PETERS 352 VALLEY BROOK RD APT C4',
  'AMBLER',
  'PA 19002',
  'SIGNATURE',
  '022 GTEUAP1 19002',
].join('\n');

check('short name grows back from the indicia line',
  h.extendSenderNameFromOcrText_('Navy Federal', NAVY_FEDERAL_OCR) === 'Navy Federal Credit Union'
  && h.extendSenderNameFromOcrText_('NAVY FEDERAL', NAVY_FEDERAL_OCR) === 'Navy Federal Credit Union');
check('a name already at full length comes back unchanged',
  h.extendSenderNameFromOcrText_('Navy Federal Credit Union', NAVY_FEDERAL_OCR) === 'Navy Federal Credit Union'
  && h.extendSenderNameFromOcrText_('Pennsylvania Department of Transportation', PENNDOT_OCR) === 'Pennsylvania Department of Transportation');
check('a blank name stays blank',
  h.extendSenderNameFromOcrText_('', NAVY_FEDERAL_OCR) === '');
check('a name with nothing after it on its line stays short',
  h.extendSenderNameFromOcrText_('Navy Federal', 'NAVY FEDERAL\nPO Box 3000\nMerrifield, VA 22119-3000') === 'Navy Federal');
check('postage words and numbers never join the name',
  h.isPostageWord_('PAID') === true
  && h.isPostageWord_('PERMIT') === true
  && h.isPostageWord_('US') === true
  && h.isPostageWord_('CREDIT') === false
  && h.isPostageWord_('UNION') === false
  && h.extendSenderNameFromOcrText_('Acme', 'FIRST CLASS MAIL U.S. POSTAGE PAID ACME PERMIT NO. 123') === 'Acme'
  && h.extendSenderNameFromOcrText_('Acme', 'ACME 123 MAIN ST') === 'Acme');
check('the fallback reads only the short name off this envelope',
  h.senderNameFromReturnAddress_(NAVY_FEDERAL_OCR) === 'Navy Federal');

// End to end, fresh scan: Gemini misses (as in production — the
// name came from the fallback), the fallback reads "Navy Federal",
// and the extension grows it to the full name.
stubs.identifyReply = () => ({ companyName: '' });
stubs.ocrText = NAVY_FEDERAL_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1014418831-036.jpg', copyBlob: () => ({}) },
  ],
};
const fresh = h.ocrScanByFilename_('msg-navy-1', '1014418831-036.jpg', true);
check('fresh scan shows the full name, not the short one',
  fresh.matchedSender === 'Navy Federal Credit Union');

// A cached short name is re-identified on reopen, without a second
// Drive OCR, and the full name lands.
stubs.userCache._store.set('DU_OCR_msg-navy-2_1014418831-036.jpg', JSON.stringify({
  text: NAVY_FEDERAL_OCR,
  returnAddress: 'PO Box 3000, Merrifield, VA 22119-3000',
  matchedSender: 'Navy Federal',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false,
  junkReasons: [],
}));
stubs.identifyReply = () => ({ companyName: '' });
stubs.driveCreateCalls = 0;
const reopened = h.ocrScanByFilename_('msg-navy-2', '1014418831-036.jpg', true);
check('reopen grows the cached short name to the full name',
  reopened.matchedSender === 'Navy Federal Credit Union' && stubs.driveCreateCalls === 0);
check('the cache now holds the full name',
  h.getOcrCache_('msg-navy-2', '1014418831-036.jpg').matchedSender === 'Navy Federal Credit Union');

finish('a shortened sender name grows back to the full name');
