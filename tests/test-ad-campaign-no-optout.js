// Informed Delivery ads ("Advertiser Campaign" pieces, and promos from
// USPS itself such as the Postal Inspection Service holiday-safety ad
// and the Postal Store ad) are not shown in the app at all: they are
// not a piece of mail. They used to render with a note instead of an
// Opt out button; now they are dropped from the digest card entirely,
// and both the subtitle count and the Mailpieces count are the
// visible-mailpiece count — not USPS's count from the digest HTML,
// which counts an ad as a mailpiece. Named
// campaign mail (AARP, Valpak) and real envelope scans keep theirs.
// Run: node tests/test-ad-campaign-no-optout.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText } = h;

const digest = {
  counts: { mailpieces: 5, packages: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'U.S. Postal Inspection Service', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
    { senderName: 'USPS Postal Store', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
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
check('USPS house ad gets no Opt out button',
  !optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'U.S. Postal Inspection Service'));
check('USPS Postal Store ad gets no Opt out button',
  !optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'USPS Postal Store'));
check('real scan still gets an Opt out button',
  optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'Envelope Scan #1'));
check('named campaign mail still gets an Opt out button',
  optOutButtons.some((b) => b.onClickAction.parameters.senderName === 'AARP'));
check('exactly two Opt out buttons on the card', optOutButtons.length === 2);

// The ads are not rendered at all — no sender title, no note.
const titles = allWidgets(card).filter((w) => w.kind === 'decoratedText').map((w) => w.text);
check('ad piece sender title is not rendered',
  !titles.some((t) => t.indexOf('Advertiser Campaign</b>') !== -1));
check('USPS house ad sender title is not rendered',
  !titles.some((t) => t.indexOf('U.S. Postal Inspection Service</b>') !== -1));
check('USPS Postal Store sender title is not rendered',
  !titles.some((t) => t.indexOf('USPS Postal Store</b>') !== -1));
check('the ad note is gone entirely',
  allText(card).indexOf('Informed Delivery ad, not a piece of mail') === -1);
check('Mailpieces count is the visible count, not the parsed count',
  card.sections.some((s) => s.header === 'Mailpieces (2)'));
check('subtitle count is the visible count, not the parsed count',
  card.header.subtitle === '2 mailpieces • 0 packages');

// A digest with only ads shows no mailpieces at all.
const adsOnly = {
  counts: { mailpieces: 0, packages: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'USPS Postal Store', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
  packages: [],
};
const adsOnlyCard = h.buildDigestCard_(adsOnly, { messageId: 'msg-2', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('ads-only digest shows no mailpieces',
  allText(adsOnlyCard).indexOf('No mailpieces in this digest.') !== -1);
check('ads-only subtitle says 0 mailpieces',
  adsOnlyCard.header.subtitle === '0 mailpieces • 0 packages');
check('ads-only digest has no Opt out buttons',
  !allWidgets(adsOnlyCard).some((w) => w.kind === 'textButton' && w.onClickAction &&
    w.onClickAction.functionName === 'handleOptOutClick'));

// The house-sender check matches only USPS's own names.
check('USPIS is a house sender', h.isUspsHouseSender_('U.S. Postal Inspection Service') === true);
check('USPS Postal Store is a house sender', h.isUspsHouseSender_('USPS Postal Store') === true);
check('USPS is a house sender', h.isUspsHouseSender_('USPS') === true);
check('Capital One is not a house sender', h.isUspsHouseSender_('Capital One') === false);
check('AARP is not a house sender', h.isUspsHouseSender_('AARP') === false);

finish('ad campaign no opt-out');
