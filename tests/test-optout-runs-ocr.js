// Opt out runs the scan OCR itself: there is one button on the digest
// card, not two. Tapping Opt out on a real envelope scan with no return
// address yet reads the address off the scan first (Drive OCR, cached
// for 6 hours) and opens the opt-out card with it filled in. When the
// digest already gave a return address, no OCR runs.
// Run: node tests/test-optout-runs-ocr.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('United Healthcare') !== -1) return { companyName: 'UnitedHealthcare' };
  if (prompt.indexOf('Capital One') !== -1) return { companyName: 'Capital One' };
  return null;
};
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '2124340221-036.jpg', copyBlob: () => ({}) },
  ],
};
stubs.ocrText = 'Capital One\nP.O. Box 85149\nRichmond, VA 23295-0001\nApply by 01/07/27';

// One button on the digest card for a real scan with no return address.
const digest = {
  counts: { mailpieces: 1, packages: 0 },
  mailpieces: [
    { senderName: 'Envelope Scan #1', isRealScan: true, hasExplicitSender: false, scanFilename: '2124340221-036.jpg', returnAddress: '' },
  ],
  packages: [],
};
const digestCard = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const buttons = allWidgets(digestCard).filter((w) => w.kind === 'textButton');
check('digest card has no Read return address button',
  !buttons.some((b) => b.text === 'Read return address from scan'));
const optOutBtn = buttons.find((b) => b.onClickAction && b.onClickAction.functionName === 'handleOptOutClick');
check('digest card has exactly one Opt out button',
  buttons.filter((b) => b.onClickAction && b.onClickAction.functionName === 'handleOptOutClick').length === 1);
check('Opt out button carries the scan filename and message id',
  !!optOutBtn && optOutBtn.onClickAction.parameters.scanFilename === '2124340221-036.jpg' &&
  optOutBtn.onClickAction.parameters.messageId === 'msg-1');

// Tapping Opt out with no address runs the OCR and fills the card in.
stubs.driveCreateCalls = 0;
const card = h.handleOptOutClick({
  parameters: { messageId: 'msg-ocr-1', scanFilename: '2124340221-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true' },
}).navigation.pushed;
check('Opt out tap runs the OCR', stubs.driveCreateCalls > 0);
const text = allText(card);
check('opt-out card shows the OCR return address', text.indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);
check('opt-out card uses the AI-identified sender name', card.header && card.header.title === 'Opt Out: Capital One');

// Tapping Opt out with an address already present runs no OCR.
stubs.driveCreateCalls = 0;
const card2 = h.handleOptOutClick({
  parameters: { messageId: 'msg-ocr-2', scanFilename: '2124340221-036.jpg', senderName: 'Capital One', hasExplicitSender: 'true', isRealScan: 'true', returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001' },
}).navigation.pushed;
check('Opt out tap with an address runs no OCR', stubs.driveCreateCalls === 0);
check('opt-out card keeps the digest address', allText(card2).indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);

// A cached OCR result from before the sender was identified: the text
// has the name, but the cached match is empty. Re-tapping Opt out must
// identify the sender from the cached text through Gemini — no fresh
// Drive OCR, no waiting out the 6-hour cache.
stubs.userCache.put('DU_OCR_msg-stale_1030398488-036.jpg', JSON.stringify({
  text: 'United Healthcare\nPO Box 1459\nMinneapolis, MN 55440-1459\nLearn more at uhcfeds.com/vision',
  returnAddress: 'PO Box 1459, Minneapolis, MN 55440-1459',
  matchedSender: '',
  isJunk: false, isCurrentResident: false, isPrstStd: false, junkReasons: []
}), 21600);
stubs.driveCreateCalls = 0;
const stale = h.ocrScanByFilename_('msg-stale', '1030398488-036.jpg', true);
check('stale cached OCR text is identified through Gemini on re-tap',
  stale.matchedSender === 'UnitedHealthcare');
check('identifying cached OCR text runs no fresh Drive OCR',
  stubs.driveCreateCalls === 0);
check('digest hint picks up the identified sender name',
  h.getOcrSenderHint_('msg-stale', '1030398488-036.jpg').senderName === 'UnitedHealthcare');

// Opt out with the address already known but the sender unnamed still
// reads the scan: the name is printed on the envelope too.
stubs.ocrText = 'United Healthcare\nPO Box 1459\nMinneapolis, MN 55440-1459\nLearn more at uhcfeds.com/vision';
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1030398488-036.jpg', copyBlob: () => ({}) },
  ],
};
stubs.driveCreateCalls = 0;
const card3 = h.handleOptOutClick({
  parameters: { messageId: 'msg-ocr-3', scanFilename: '1030398488-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true', returnAddress: 'PO Box 1459, Minneapolis, MN 55440-1459' },
}).navigation.pushed;
check('Opt out tap with an address but no sender name still runs the OCR',
  stubs.driveCreateCalls > 0);
check('Opt out tap names the card from the AI-identified sender',
  card3.header && card3.header.title === 'Opt Out: UnitedHealthcare');

finish('opt-out runs OCR');
