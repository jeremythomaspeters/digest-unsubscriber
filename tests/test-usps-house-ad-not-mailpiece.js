// A USPS house ad is not a mailpiece: the Sep 29, 2026 digest's only
// piece was a USPS Informed Delivery house ad ("Know When Your Mail is
// Delivered" — "Marketing Message: No physical mail is associated with
// this notification"), but the card showed "1 mailpiece" for USPS
// Informed Delivery. The house-sender list matched 'usps' and
// 'informed delivery' separately, but not the combined name the
// campaign FROM line actually uses. A real envelope scan is still
// never dropped, even when it is named this way.
// Run with: node tests/test-usps-house-ad-not-mailpiece.js
const h = require('./harness');
const { check, finish, allText } = h;

function scan(senderName, scanFilename) {
  return {
    senderName: senderName, isRealScan: true, hasExplicitSender: false,
    scanFilename: scanFilename, imageDataUrl: '', returnAddress: '',
    isJunk: false, isCurrentResident: false, isPrstStd: false,
    isNonprofit: false, junkReasons: [],
  };
}
function campaign(senderName) {
  return {
    senderName: senderName, isRealScan: false, hasExplicitSender: true,
    scanFilename: '', imageDataUrl: '', returnAddress: '',
    isJunk: false, isCurrentResident: false, isPrstStd: false,
    isNonprofit: false, junkReasons: [],
  };
}
function digestCard(pieces, messageId) {
  return h.buildDigestCard_(
    { counts: { mailpieces: pieces.length }, mailpieces: pieces },
    { messageId: messageId || 'msg-sep29', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
}

check('USPS Informed Delivery is a house sender',
  h.isUspsHouseSender_('USPS Informed Delivery') === true);
check('a real sender is not a house sender',
  h.isUspsHouseSender_('Valpak') === false);

// The Sep 29 shape: campaign FROM line plus campaign art, no scan.
const sep29 = h.testParseDigestHtml([
  '<html><body>',
  '<p>You have <span id="total-mailpieces">1</span> mailpiece(s) and <span id="total-packages">0</span> inbound package(s) arriving soon.</p>',
  '<p>FROM: <span id="campaign-from-span-id">USPS Informed Delivery</span></p>',
  '<img src="cid:mailer-1202127311.jpg" alt="campaign">',
  '<img src="cid:content-1202127311.jpg" alt="RideAlong image">',
  '</body></html>',
].join('\n'));
check('Sep 29 ad parses as one campaign piece, not a scan',
  sep29.mailpieces.length === 1 && sep29.mailpieces[0].isRealScan === false);
const sep29Card = h.buildDigestCard_(sep29, { messageId: 'msg-sep29', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('Sep 29 card says 0 mailpieces', sep29Card.header.subtitle === '0 mailpieces');
check('Sep 29 card says no mailpieces in this digest',
  allText(sep29Card).indexOf('No mailpieces in this digest.') !== -1);
check('Sep 29 card never shows the ad sender',
  allText(sep29Card).indexOf('USPS Informed Delivery') === -1);

// Both sides of the name, fabricated.
const adOnly = digestCard([campaign('USPS Informed Delivery')]);
check('a house ad named USPS Informed Delivery is dropped', adOnly.header.subtitle === '0 mailpieces');
const realScan = digestCard([scan('USPS Informed Delivery', '1030148684-036.jpg')]);
check('a real scan named USPS Informed Delivery is still counted', realScan.header.subtitle === '1 mailpiece');

finish('a USPS house ad is not a mailpiece');
