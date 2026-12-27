// The Jul 18, 2026 digest named the Mail Processing Center scan
// "CPL" — and the Jul 25 digest left the same sender unnamed. The
// digest itself names neither: the raw Jul 18 message (id
// 19f7501386384e7e) contains no "CPL" and no FROM heading for the
// mailpiece. The name came from the scan read: the "MAIL PROCESSING
// CENTER" line is cut off at the top of the envelope window, and
// Drive OCR reads the visible slivers as "CPL" (verified by running
// the clipped scan through Drive OCR, Dec 26, 2026). Gemini echoes
// it, because it is in the OCR text, and the return-address fallback
// reads the same fragment — so both namers trusted a clipped line.
//
// Two fixes: a one-token name of three letters or fewer is a
// fragment, not a name, so it is rejected wherever it comes from;
// and a sender name is remembered by return address, so a name
// learned from one clean scan (or typed in by the user) is reused
// for the next scan from the same address — the same company sending
// again.
// Run with: node tests/test-sender-name-memory.js
const h = require('./harness');
const { check, finish, stubs } = h;

// Drive OCR's exact text for the clipped Jul 18 scan
// (1009067607-036.jpg), from the converted Doc.
const CLIPPED_OCR = [
  'CPL',
  'Dept OP1001',
  'PO Box 600',
  'Oaks, PA 19456-0800',
  'Do Not Remit Payment to this Address',
  'Temp - Return Service Requested',
  'ADDRESSEE',
  'JEREMY T PETERS',
  '352 VALLEY BROOK RD APT C4 AMBLER PA 19002-4343',
  'PRESORTED FIRST-CLASS MAIL U.S. POSTAGE PAID',
  'DPCH',
  'FIRST-CLASS',
].join('\n');

// The Jul 25 scan of the same envelope, name line fully visible.
const FULL_OCR = [
  'MAIL PROCESSING CENTER',
  'Dept OPI001',
  'PO Box 600',
  'Oaks, PA 19456-0600',
  'Do Not Remit Payment to this Address',
  'Temp - Return Service Requested',
  'FIRST-CLASS',
  'ADDRESSEE:',
  'JEREMY T PETERS',
  '352 VALLEY BROOK RD APT C4',
  'AMBLER PA 19002-4343',
  'PRESORTED',
  'FIRST-CLASS MAIL',
  'U.S. POSTAGE PAID',
  'DPCH',
].join('\n');

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343');
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1009067607-036.jpg', copyBlob: () => ({}) },
  ],
};

// The clipped line is a fragment: both namers reject it.
stubs.identifyReply = () => ({ companyName: 'CPL' });
check('Gemini answer "CPL" is rejected as a fragment',
  h.identifyOcrSender_(CLIPPED_OCR) === '');
check('fallback rejects the "CPL" fragment line',
  h.senderNameFromReturnAddress_(CLIPPED_OCR) === '');

// A real four-letter name is kept.
stubs.identifyReply = () => ({ companyName: 'AARP' });
check('a real four-letter name is kept',
  h.identifyOcrSender_(FULL_OCR) === 'AARP');

// The full scan still names the sender from the return address.
check('full scan still falls back to Mail Processing Center',
  h.senderNameFromReturnAddress_(FULL_OCR) === 'Mail Processing Center');

// The memory key ignores a misread +4: 19456-0800 and 19456-0600
// are the same sender.
check('same key for both +4 misreads',
  h.senderAddressKey_('PO Box 600, Oaks, PA 19456-0800') ===
  h.senderAddressKey_('PO Box 600, Oaks, PA 19456-0600') &&
  h.senderAddressKey_('PO Box 600, Oaks, PA 19456-0600') === 'pobox-600-19456');
check('street key skips the suite',
  h.senderAddressKey_('24 Greenway Plaza Dr, Suite 610, Houston, TX 77046') === '24-greenway-plaza-dr-77046');
check('street key handles a spelled-out number',
  h.senderAddressKey_('One CVS Drive, Mail Code 1107, Woonsocket, RI 02896-0811') === '1-cvs-dr-02896');
check('no address anchor means no key',
  h.senderAddressKey_('Ambler, PA 19002') === '');

// A fragment is never remembered.
h.rememberSenderByAddress_('PO Box 600, Oaks, PA 19456-0600', 'CPL');
check('a fragment is never remembered',
  h.senderNameByAddress_('PO Box 600, Oaks, PA 19456-0800') === '');

// End to end, clipped scan, memory seeded from the clean scan:
// the remembered name fills in after both namers reject "CPL".
h.rememberSenderByAddress_('PO Box 600, Oaks, PA 19456-0600', 'Mail Processing Center');
stubs.identifyReply = () => ({ companyName: 'CPL' });
stubs.ocrText = CLIPPED_OCR;
stubs.driveCreateCalls = 0;
const remembered = h.ocrScanByFilename_('msg-cpl-1', '1009067607-036.jpg', true);
check('clipped scan gets the remembered name',
  remembered.matchedSender === 'Mail Processing Center');

// End to end, clipped scan, memory empty: the name stays blank
// instead of showing a wrong one — the card asks the user.
stubs.userProps.deleteProperty('DU_SENDER_BY_ADDR_pobox-600-19456');
stubs.identifyReply = () => ({ companyName: 'CPL' });
stubs.ocrText = CLIPPED_OCR;
const blank = h.ocrScanByFilename_('msg-cpl-2', '1009067607-036.jpg', true);
check('clipped scan with no memory stays blank, not "CPL"',
  blank.matchedSender === '');

// A clean scan saves its name to the memory for the next one.
stubs.identifyReply = () => ({ companyName: 'Mail Processing Center' });
stubs.ocrText = FULL_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1010216764-036.jpg', copyBlob: () => ({}) },
  ],
};
h.ocrScanByFilename_('msg-cpl-3', '1010216764-036.jpg', true);
check('a clean scan saves its name for the clipped one',
  h.senderNameByAddress_('PO Box 600, Oaks, PA 19456-0800') === 'Mail Processing Center');

// A stale cached "CPL" is cleared on reopen, without a second
// Drive OCR, and the remembered name replaces it.
stubs.userCache._store.set('DU_OCR_msg-cpl-4_1009067607-036.jpg', JSON.stringify({
  text: CLIPPED_OCR,
  returnAddress: 'PO Box 600, Oaks, PA 19456-0800',
  matchedSender: 'CPL',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false,
  junkReasons: [],
}));
stubs.identifyReply = () => ({ companyName: 'CPL' });
stubs.driveCreateCalls = 0;
const reopened = h.ocrScanByFilename_('msg-cpl-4', '1009067607-036.jpg', true);
check('reopen clears the stale cached "CPL"',
  reopened.matchedSender === 'Mail Processing Center' && stubs.driveCreateCalls === 0);
check('the cache no longer holds "CPL"',
  h.getOcrCache_('msg-cpl-4', '1009067607-036.jpg').matchedSender === 'Mail Processing Center');

// A name the user types in is remembered for the next scan.
h.handleSetSenderNameAndContinue({
  formInput: { companyName: 'Mail Processing Center' },
  parameters: { returnAddress: 'PO Box 600, Oaks, PA 19456-0800', messageId: 'msg-cpl-5', scanFilename: '1009067607-036.jpg' },
});
check('a typed-in name is remembered by return address',
  h.senderNameByAddress_('PO Box 600, Oaks, PA 19456-0600') === 'Mail Processing Center');

finish('a clipped name line is a fragment, and the sender is remembered by return address');
