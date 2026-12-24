// Informed Delivery ads ("Advertiser Campaign" pieces) get no Opt out
// button: they are ride-along ad art, not a piece of mail, and the only
// way to stop them is to unsubscribe from Informed Delivery. Named
// campaign mail (AARP, Valpak) and real envelope scans keep theirs.
// Run: node tests/test-ad-campaign-no-optout.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText } = h;

const digest = {
  counts: { mailpieces: 3, packages: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'Envelope Scan #1', isRealScan: true, hasExplicitSender: false, scanFilename: '2124856459-036.jpg', returnAddress: '' },
    { senderName: 'AARP', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
  packages: [],
};
const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const optOutButtons = allWidgets(card).filter((w) => w.kind === 'textButton' && w.onClickAction &&
  w.onClickAction.functionName === 'handleOptOutClick');

check('ad piece gets no Opt out button',
  !optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'Advertiser Campaign'));
check('real scan still gets an Opt out button',
  optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'Envelope Scan #1'));
check('named campaign mail still gets an Opt out button',
  optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'AARP'));
check('exactly two Opt out buttons on the card', optOutButtons.length === 2);
check('card explains the ad has no sender to opt out from',
  allText(card).indexOf('Informed Delivery ad, not a piece of mail') !== -1);
check('card says the only way to stop the ads is to unsubscribe',
  allText(card).indexOf('unsubscribe from Informed Delivery') !== -1);

finish('ad campaign no opt-out');
