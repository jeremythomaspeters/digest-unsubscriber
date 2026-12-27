// The recipient is not the sender: the Aug 20, 2026 digest (message
// id 1a01f658e2c85e1b, scan 1014406225-036.jpg) named its PennDOT
// mailpiece "Penndot Jeremy Thomas Peters" — the user's own name,
// after the indicia word. The name should be blank (the card asks)
// or the sender's, never the recipient's.
//
// Root cause, verified against Drive OCR's exact text for the scan
// (converted Doc, read Dec 27, 2026, deleted after): the PennDOT
// envelope's return block has no street address and no P.O. Box —
// "Bureau of Driver Licensing / Harrisburg, PA 17104-2516" — so the
// return-address fallback's street anchor fell through to the only
// street match in the text, the delivery address "352 VALLEY BROOK
// RD", and walked up from it. The line above the anchor is the
// recipient's name on the same line ("JEREMY THOMAS PETERS 352
// VALLEY BROOK RD APT C4"), and the own-name guard missed it
// because the saved profile name ("Jeremy Peters") leaves out the
// middle name. The line above that is the indicia word "PENNDOT",
// so the fallback joined the two into "Penndot Jeremy Thomas
// Peters".
//
// Fix, in three layers: the street anchor never lands on the user's
// own street (number + street-name words from the saved address);
// the own-name guard matches the saved name's words in order, so a
// middle name no longer hides the recipient; and any name
// containing the user's own name is rejected wherever it comes
// from — the fallback, Gemini's answer, and a stale cached name,
// which re-identifies on reopen like "CPL" and a headline name do.
// The envelope has no usable return address either (the delivery
// address is skipped), so that stays blank too.
// Run with: node tests/test-sender-name-not-own.js
const h = require('./harness');
const { check, finish, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// Drive OCR's exact text for the Aug 20 PennDOT scan
// (1014406225-036.jpg).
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

const BAD_NAME = 'Penndot Jeremy Thomas Peters';

// The fallback finds no sender anchor on this envelope — it stays
// blank instead of naming the recipient.
check('fallback does not name the recipient as the sender',
  h.senderNameFromReturnAddress_(PENNDOT_OCR) === '');

// The envelope has no usable return address: the delivery address
// is the user's own and is skipped.
check('return address stays blank, not the delivery address',
  h.extractReturnAddressFromOcrText_(PENNDOT_OCR) === '');

// The street check: his street is his, other streets are not.
check('own street is recognised, other streets are not',
  h.isOwnStreet_('352 VALLEY BROOK RD') === true
  && h.isOwnStreet_('510 N Third Street') === false
  && h.isOwnStreet_('352 Main St') === false
  && h.isOwnStreet_('100 Race St') === false);

// The own-name check: a middle name does not hide the recipient.
check('middle name does not hide the recipient',
  h.lineIsOwnName_('JEREMY THOMAS PETERS', 'Jeremy Peters') === true
  && h.lineIsOwnName_('JEREMY PETERS', 'Jeremy Peters') === true
  && h.lineIsOwnName_('Pennsylvania Democratic Party', 'Jeremy Peters') === false
  && h.lineIsOwnName_('PENNDOT', 'Jeremy Peters') === false);
check('a name containing the recipient is rejected',
  h.nameHasOwnName_(BAD_NAME) === true
  && h.nameHasOwnName_('Pennsylvania Democratic Party') === false);

// End to end, fresh scan: Gemini names nothing (the single-call
// miss seen in production — see below), the fallback finds no
// anchor, and the card gets a blank name instead of the recipient's.
stubs.identifyReply = () => ({ companyName: '' });
stubs.ocrText = PENNDOT_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1014406225-036.jpg', copyBlob: () => ({}) },
  ],
};
const fresh = h.ocrScanByFilename_('msg-penndot-1', '1014406225-036.jpg', true);
check('fresh scan stays blank, not the recipient',
  fresh.matchedSender === '');

// A stale cached recipient name is cleared on reopen, without a
// second Drive OCR.
stubs.userCache._store.set('DU_OCR_msg-penndot-2_1014406225-036.jpg', JSON.stringify({
  text: PENNDOT_OCR,
  returnAddress: '',
  matchedSender: BAD_NAME,
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false,
  junkReasons: [],
}));
stubs.identifyReply = () => ({ companyName: '' });
stubs.driveCreateCalls = 0;
const reopened = h.ocrScanByFilename_('msg-penndot-2', '1014406225-036.jpg', true);
check('reopen clears the stale cached recipient name',
  reopened.matchedSender === '' && stubs.driveCreateCalls === 0);
check('the cache no longer holds the recipient name',
  h.getOcrCache_('msg-penndot-2', '1014406225-036.jpg').matchedSender === '');

// Gemini does name this envelope when asked — verified live Dec 27,
// 2026, running the add-on's exact identify prompt against this
// exact OCR text twice, and it returned "Pennsylvania Department
// of Transportation" both times. The blank above was a single-call
// miss, not the prompt (which already asks for the sender by name,
// and a government department counts). A fresh scan with Gemini
// naming it gets the name, and a blank cached name re-identifies
// on the next open, so the card picks it up without waiting out
// the 6-hour cache.
stubs.identifyReply = () => ({ companyName: 'Pennsylvania Department of Transportation' });
stubs.ocrText = PENNDOT_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1014406225-036.jpg', copyBlob: () => ({}) },
  ],
};
const named = h.ocrScanByFilename_('msg-penndot-3', '1014406225-036.jpg', true);
check('Gemini naming the envelope names the card',
  named.matchedSender === 'Pennsylvania Department of Transportation');

finish('the recipient is not the sender');
