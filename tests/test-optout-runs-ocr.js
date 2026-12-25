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
check('opt-out card uses the OCR-matched sender name', card.header && card.header.title === 'Opt Out: Capital One');

// Tapping Opt out with an address already present runs no OCR.
stubs.driveCreateCalls = 0;
const card2 = h.handleOptOutClick({
  parameters: { messageId: 'msg-ocr-2', scanFilename: '2124340221-036.jpg', senderName: 'Capital One', hasExplicitSender: 'true', isRealScan: 'true', returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001' },
}).navigation.pushed;
check('Opt out tap with an address runs no OCR', stubs.driveCreateCalls === 0);
check('opt-out card keeps the digest address', allText(card2).indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);

finish('opt-out runs OCR');
