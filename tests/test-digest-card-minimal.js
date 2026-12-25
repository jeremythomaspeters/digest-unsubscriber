// The digest card stays minimal: the count lives only in the card
// subtitle at the top ("N mailpieces"). No "Mailpieces (N)" section
// header, no "Real Envelope Scan (1022494624-036.jpg)" kind/filename
// line, and no "Envelope Scan #N" heading for an unnamed scan — an
// unnamed scan shows just its image and the Opt out button. A piece
// with a real sender name still shows the name.
// (Oct 5, 2026 digest: one Labcorp scan showed all three — "Mailpieces
// (1)", "Real Envelope Scan (1022494624-036.jpg)", "Envelope Scan #1" —
// above a single image and button.)
// Run with: node tests/test-digest-card-minimal.js
const h = require('./harness');
const { check, finish, allWidgets, allText } = h;

const digest = h.testParseDigestHtml(h.getSampleDigestHtml_());
const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const text = card.sections.map((s) => s.header || '').join('\n') + '\n' + allText(card);

check('count is kept at the top', card.header.subtitle === '4 mailpieces');
check('no Mailpieces (N) section header',
  !card.sections.some((s) => (s.header || '').indexOf('Mailpieces') === 0));
check('no Real Envelope Scan label', text.indexOf('Real Envelope Scan') === -1);
check('no Advertiser Campaign label', text.indexOf('Advertiser Campaign') === -1);
check('no jpeg filename anywhere', text.indexOf('.jpg') === -1);
check('no Envelope Scan # placeholder heading', text.indexOf('Envelope Scan #') === -1);
check('named pieces still show their sender names',
  text.indexOf('AARP') !== -1 && text.indexOf('Valpak') !== -1 &&
  text.indexOf('First National Bank') !== -1);
check('every piece still has an Opt out button',
  allWidgets(card).filter((w) => w.kind === 'textButton' && w.onClickAction &&
    w.onClickAction.functionName === 'handleOptOutClick').length === 4);
check('unnamed scan still has its Opt out button wired by placeholder name',
  allWidgets(card).some((w) => w.kind === 'textButton' && w.onClickAction &&
    w.onClickAction.functionName === 'handleOptOutClick' &&
    /^Envelope Scan #/.test(w.onClickAction.parameters.senderName || '')));

// The Oct 5 case: a single unnamed scan, like the Labcorp piece.
const single = {
  counts: { mailpieces: 1 },
  mailpieces: [
    { senderName: 'Envelope Scan #1', isRealScan: true, hasExplicitSender: false, scanFilename: '1022494624-036.jpg', imageDataUrl: 'data:image/jpeg;base64,xxx', returnAddress: '' },
  ],
};
const singleCard = h.buildDigestCard_(single, { messageId: 'msg-2', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const singleText = singleCard.sections.map((s) => s.header || '').join('\n') + '\n' + allText(singleCard);
check('single unnamed scan: subtitle keeps the count', singleCard.header.subtitle === '1 mailpiece');
check('single unnamed scan: no section header', !singleCard.sections.some((s) => (s.header || '').length > 0));
check('single unnamed scan: no kind label, filename, or placeholder heading',
  singleText.indexOf('Real Envelope Scan') === -1 && singleText.indexOf('.jpg') === -1 &&
  singleText.indexOf('Envelope Scan #') === -1);
check('single unnamed scan: image and Opt out button still shown',
  allWidgets(singleCard).some((w) => w.kind === 'image') &&
  allWidgets(singleCard).some((w) => w.kind === 'textButton' && w.onClickAction &&
    w.onClickAction.functionName === 'handleOptOutClick'));

finish('digest card is minimal');
