// A real envelope scan from USPS itself is a mailpiece, not a house
// ad: the Nov 13, 2026 digest's one real piece was a First-Class
// letter from the Springfield Postmaster (Permit No. G-10), addressed to
// the user by name. The auto-identify named it "United States Postal
// Service", the old house-sender filter dropped it, and the card read
// "0 mailpieces". The house filter now drops a USPS sender only when
// the piece is ad art (not a real scan) — the Postal Store and Postal
// Inspection Service campaign promos still disappear.
// Run with: node tests/test-usps-scan-counted.js
const h = require('./harness');
const { check, finish, allWidgets, allText, stubs } = h;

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
    { messageId: messageId || 'msg-usps-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
}

// The live Nov 13 path: the sample digest's unnamed scan, once the
// auto-identify has named it United States Postal Service.
stubs.userCache._store.set('DU_OCR_msg-usps-1_778899001122-058.jpg', JSON.stringify({
  text: 'UNITED STATES POSTAL SERVICE\nPOSTMASTER/MANAGER\n200 W BUTLER AVE\nSPRINGFIELD IL 62701-9998\nFirst-Class Mail\nALEX T MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701-1234',
  returnAddress: '200 W Butler Ave, Springfield, IL 62701-9998',
  matchedSender: 'United States Postal Service',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [],
}));
const sampleCard = h.buildDigestCard_(h.testParseDigestHtml(), { messageId: 'msg-usps-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('USPS-identified scan is still counted', sampleCard.header.subtitle === '4 mailpieces');
check('USPS-identified scan shows its name on the card',
  allText(sampleCard).indexOf('United States Postal Service') !== -1);
check('USPS-identified scan still has its Opt out button',
  allWidgets(sampleCard).some((w) => w.kind === 'textButton' && w.onClickAction &&
    w.onClickAction.functionName === 'handleOptOutClick' &&
    w.onClickAction.parameters.senderName === 'United States Postal Service'));

// The Nov 13 digest itself: a Postal Store campaign ad plus the
// Postmaster's letter.
const nov13 = digestCard([campaign('USPS Postal Store'), scan('United States Postal Service', '1030148684-036.jpg')]);
check('Nov 13 digest counts the Postmaster letter', nov13.header.subtitle === '1 mailpiece');
check('Nov 13 digest still drops the Postal Store ad',
  allText(nov13).indexOf('USPS Postal Store') === -1);

// Both sides of the scan branch.
const bareUspsScan = digestCard([scan('USPS', '1030148684-036.jpg')]);
check('a real scan named USPS is counted', bareUspsScan.header.subtitle === '1 mailpiece');
const uspsCampaign = digestCard([campaign('USPS')]);
check('a campaign piece named USPS is still dropped', uspsCampaign.header.subtitle === '0 mailpieces');
const uspisCampaign = digestCard([campaign('U.S. Postal Inspection Service')]);
check('a USPIS campaign ad is still dropped', uspisCampaign.header.subtitle === '0 mailpieces');
check('an ads-only digest still says no mailpieces',
  allText(uspisCampaign).indexOf('No mailpieces in this digest.') !== -1);

finish('a USPS scan is counted as a mailpiece');
