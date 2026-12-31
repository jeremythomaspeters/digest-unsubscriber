// Every real scan shows its mail class, read from the indicia — not
// just marketing/nonprofit pieces. the user's screenshots (Dec 27, 2026)
// show only the GIANT piece (Nov 20 digest) carrying a label; the
// Monitor Data piece (Nov 21), the Capital One piece (Dec 18), and both
// Amazon pieces (Dec 26) show none. The Jul 6, 2026 BlueCross
// BlueShield piece shows none either: its permit imprint prints the
// class itself ("MARKETING MAIL"), which no pattern matched, and the
// 6-hour OCR cache kept the empty class after the detector was fixed
// — so a cached entry now re-derives its class from the cached text.
// detectJunkIndicia_ flagged a piece, and its Presorted First-Class
// guard deliberately kept First-Class out of the junk decision — but
// the class itself was never shown. Now "First-Class Mail" is a label
// like the others: PRST STD is "USPS Marketing Mail", a nonprofit
// indicia is "Nonprofit", and a Presorted First-Class indicia is
// "First-Class Mail" — First-Class is still never a junk reason.
// Fixtures are exact Drive OCR text from real scans (never invented):
// Monitor Data (Nov 21 digest, scan 2119620060-036.jpg) and Capital One
// (Dec 18 digest, scan 2124340221-036.jpg) were read Dec 27, 2026 via
// Drive upload → docs read → delete; the Amazon/CVS/PennDOT/Navy
// Federal texts are the same fixtures as
// tests/test-sender-name-sentence-not-name.js. Capital One's indicia
// reads "PRESORTED STANDARD" — not First-Class — so it is USPS
// Marketing Mail. The Dec 18 digest names its scan "Capital One" via a
// campaign FROM heading, so the named-scan class read is exercised too.
// Dec 29, 2026: three more First-Class wordings from the user's
// reopened May–July digests — "Presort First Class" (NALC, Jul 2),
// "FIRST CLASS PRESORTED" (Xfinity, Jun 1), "First Class U.S.
// Postage" (Navy Federal, May 9) — none matched, so those cards
// showed no class line. The match now covers them.
// Run with: node tests/test-mail-class-first-class.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('Monitor Data') !== -1) return { companyName: 'Monitor Data Corporation' };
  if (prompt.indexOf('Amazon') !== -1) return { companyName: 'Amazon.com' };
  if (prompt.indexOf('CAPITAL ONE') !== -1) return { companyName: 'Capital One' };
  if (prompt.indexOf('PENNDOT') !== -1) return { companyName: 'Pennsylvania Department of Transportation' };
  if (prompt.indexOf('NAVY FEDERAL') !== -1) return { companyName: 'Navy Federal Credit Union' };
  if (prompt.indexOf('CVS') !== -1) return { companyName: 'CVS Pharmacy' };
  return null;
};
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '2119620060-036.jpg', copyBlob: () => ({}) },
    { getName: () => '2124340221-036.jpg', copyBlob: () => ({}) },
    { getName: () => '2125774154-036.jpg', copyBlob: () => ({}) },
    { getName: () => '2125815968-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1014406225-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1014418831-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1006899445-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1012736264-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1011482571-036.jpg', copyBlob: () => ({}) },
  ],
};

// Drive OCR's exact text for the Nov 21 Monitor Data scan
// (2119620060-036.jpg, message id 1a1fe4579b9843eb).
const MONITOR_DATA_OCR = [
  'Monitor Data Corporation "Technology for Energy Efficiency" P.O. Box 517',
  'Glenside, PA 19038-0517',
  'Forwarding Service Requested',
  'IMPORTANT: STATEMENT ENCLOSED',
  '627010001 C017',
  'Alex Morgan',
  '123 Main Street Apt. 4',
  'Springfield, IL 62701',
  'PRESORTED FIRST-CLASS MAIL US POSTAGE PAID FT. WASHINGTON, PA PERMIT NO. 906',
].join('\n');

// Drive OCR's exact text for the Dec 18 Capital One scan
// (2124340221-036.jpg, message id 1a289439e049ead5). The envelope
// background print is repeated "CONGRATS!" — the return-address
// extractor already tolerates that noise.
const CAPITAL_ONE_OCR = [
  'CON',
  'CAPITAL ONE',
  'CONGRATS',
  'P.O. Box 85149',
  '5!',
  'Richmond, VA 23295-0001',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CO',
  'TS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'ATS!',
  'COATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONG',
  'CONGR',
  'PRESORTED STANDARD',
  'U.S. POSTAGE PAID CAPITAL ONE',
  'CO RATS!',
  'Apt. 4',
  'Jane J. Chiffens, Jr.',
  '0079137 007 007 14713',
  'Apply by 01/07/27 for this pre-qualified offer',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'C',
  'Springfield, IL 62701',
  'GRATS ADOL CONGRATS!',
  'CONGRATS!',
  '123 Main St.',
  'TS!',
  'CONGRATS!',
  'CONGRA',
  'CONGRATS!',
  'CONGRATS!',
  'ATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGR',
  'CONGRATS!',
  'CONGRATS!',
  'NGRATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONO',
  'ATS!',
  'CONGRATS!',
  'CONGRATS!',
  'CONGR',
  'CON',
  'CONGRATS!',
].join('\n');

// Drive OCR's exact text for the Dec 26 Amazon scans
// (2125774154-036.jpg and 2125774156-036.jpg).
const AMAZON_OCR = [
  'Amazon.com Amazon.com',
  '7197 white oak ave Reseda CA 91335 113-9412175-8540253 EMC-RDCOOL-STICKERS-3227',
  '$0.780',
  'US POSTAGE IMI FIRST-CLASS FROM 91335 12/21/2026 Stamps.com',
  'YOUR AMAZON.COM',
  'ORDER ENCLOSED',
  'ALEX MORGAN',
  '123 MAIN ST APT 4 SPRINGFIELD IL 62701',
  '06350014950153',
].join('\n');

// Drive OCR's exact text for the Dec 26 CVS scan (2125815968-036.jpg).
const CVS_OCR = [
  'One CVS Drive',
  'Mail Code 1107',
  'Woonsocket, RI 02896-0811',
  'PRSRT STO',
  'US. Postage',
  'PAID CVS Pharmacy',
  'Your local CVS Pharmacy is here for you',
  'We\'re committed to supporting your health. Whether it\'s immunizations, Rx delivery or helping you look for ways to save, we make it easier to access the care you need.',
  'Pick up prescriptions at the pharmacy or get eligible prescriptions delivered the same day',
  'Our pharmacists can search manufacturer coupons, insurance coverage and more ways to save" Manage and refill prescriptions in the CVS Health app',
  'This is not a bill. It is a marketing message from CVS Pharmacy".',
  'Postmaster, please deliver from 12/28/2026 through 12/31/2026.',
  'D: P105 T4221',
  'Alex Morgan',
  '123 Main St Apt 4 Springfield IL 62701',
  '00404868011',
  'W9431702',
  'MIX',
  'FSC',
  'FSC" C018141',
].join('\n');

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
  'ALEX TAYLOR MORGAN 123 MAIN ST APT 4',
  'SPRINGFIELD',
  'IL 62701',
  'SIGNATURE',
  '022 GTEUAP1 62701',
].join('\n');

// Drive OCR's exact text for the Aug 20 Navy Federal scan
// (1014418831-036.jpg).
const NAVY_FEDERAL_OCR = [
  'NAVY FEDERAL',
  'PO Box 3000',
  'Credit Union Merrifield, VA 22119-3000',
  'ELECTRONIC SERVICE REQUESTED',
  'E-2025 (5-24)',
  'ALEX MORGAN',
  '123 MAIN ST APT 4 SPRINGFIELD IL 62701',
  '017 CBEBAP1 62701',
  'PRE-SORTED',
  'FIRST CLASS MAIL U.S. POSTAGE PAID NAVY FEDERAL CREDIT UNION',
].join('\n');

// Drive OCR's exact text for the Jul 6 BlueCross BlueShield scan
// (1006899445-036.jpg, message id 19f376ae228e01b5), read Dec 27, 2026
// via Drive upload → docs read → delete. The recipient block below is
// the fictional test identity, not the real envelope's — the rest is
// exact. Its permit imprint prints the class itself ("MARKETING MAIL"),
// with no PRST STD anywhere on the envelope.
const BCBS_OCR = [
  'BlueCross',
  'BlueShield',
  'Federal Employee Program.',
  'PO Box 890062 Camp Hill, PA 17089-0062',
  'MARKETING MAIL',
  'US. POSTAGE',
  'PAID FORGE',
  'EP14-3302 (R3-25)',
  '7',
  'FJCSIPI',
  '15002',
  '000082',
  'ALEX MORGAN',
  '123 MAIN ST APT 4 SPRINGFIELD IL 62701',
].join('\n');

// Every First-Class indicia variant reads "First-Class Mail" and is
// never a junk reason.
const FIRST_CLASS_VARIANTS = [
  'PRESORTED FIRST-CLASS MAIL',
  'PRSRT FIRST-CLASS',
  'PRE-SORTED FIRST CLASS MAIL',
  'PRESORTED FIRST CLASS MAIL',
  'FIRST-CLASS MAIL',
  'US POSTAGE IMI FIRST-CLASS FROM 91335 12/21/2026 Stamps.com',
  'Presort First Class US Postage PAID Southern, MD Permit # 139',
  'FIRST CLASS PRESORTED U.S. POSTAGE PAID PERMIT NO. 1415 MAILED FROM 33431',
  'First Class U.S. Postage PAID Permit # 467 Pensacola, FL',
  'FCM LETTER',
];
let variantsOk = true;
for (let i = 0; i < FIRST_CLASS_VARIANTS.length; i++) {
  const d = h.detectJunkIndicia_(FIRST_CLASS_VARIANTS[i]);
  if (d.mailClass !== 'First-Class Mail' || d.isJunk !== false || d.isPrstStd !== false) variantsOk = false;
}
check('every First-Class indicia variant reads "First-Class Mail", never junk', variantsOk);
check('"Presort First Class" (NALC, Jul 2 digest) reads "First-Class Mail"',
  h.detectJunkIndicia_('Presort First Class US Postage PAID Southern, MD Permit # 139').mailClass === 'First-Class Mail' &&
  h.detectJunkIndicia_('Presort First Class US Postage PAID Southern, MD Permit # 139').isJunk === false);
check('"FIRST CLASS PRESORTED" (Xfinity, Jun 1 digest) reads "First-Class Mail"',
  h.detectJunkIndicia_('FIRST CLASS PRESORTED U.S. POSTAGE PAID PERMIT NO. 1415 MAILED FROM 33431').mailClass === 'First-Class Mail' &&
  h.detectJunkIndicia_('FIRST CLASS PRESORTED U.S. POSTAGE PAID PERMIT NO. 1415 MAILED FROM 33431').isJunk === false);
check('"First Class U.S. Postage" (Navy Federal, May 9 digest) reads "First-Class Mail"',
  h.detectJunkIndicia_('First Class U.S. Postage PAID Permit # 467 Pensacola, FL').mailClass === 'First-Class Mail' &&
  h.detectJunkIndicia_('First Class U.S. Postage PAID Permit # 467 Pensacola, FL').isJunk === false);
check('"PRESORTED STANDARD" still reads "USPS Marketing Mail"',
  h.detectJunkIndicia_('PRESORTED STANDARD\nU.S. POSTAGE PAID').mailClass === 'USPS Marketing Mail' &&
  h.detectJunkIndicia_('PRESORTED STANDARD\nU.S. POSTAGE PAID').isJunk === true);
check('a Presorted First-Class piece is not flagged as marketing mail',
  h.detectJunkIndicia_(MONITOR_DATA_OCR).isPrstStd === false &&
  h.detectJunkIndicia_(MONITOR_DATA_OCR).reasons.length === 0 &&
  h.detectJunkIndicia_(AMAZON_OCR).isPrstStd === false &&
  h.detectJunkIndicia_(AMAZON_OCR).reasons.length === 0);

// End to end on the exact OCR texts: the class lands on the OCR result.
stubs.ocrText = MONITOR_DATA_OCR;
let r = h.ocrScanByFilename_('msg-mc-1', '2119620060-036.jpg', true);
check('Monitor Data scan reads "First-Class Mail", not marketing',
  r.mailClass === 'First-Class Mail' && r.isJunk === false && r.isPrstStd === false &&
  r.matchedSender === 'Monitor Data Corporation');

stubs.ocrText = CAPITAL_ONE_OCR;
r = h.ocrScanByFilename_('msg-mc-2', '2124340221-036.jpg', true);
check('Capital One scan reads "USPS Marketing Mail" (PRESORTED STANDARD)',
  r.mailClass === 'USPS Marketing Mail' && r.isJunk === true && r.isPrstStd === true &&
  r.matchedSender === 'Capital One');

stubs.ocrText = AMAZON_OCR;
r = h.ocrScanByFilename_('msg-mc-3', '2125774154-036.jpg', true);
check('Amazon scan reads "First-Class Mail" (IMI FIRST-CLASS), not marketing',
  r.mailClass === 'First-Class Mail' && r.isJunk === false && r.isPrstStd === false &&
  r.matchedSender === 'Amazon.com');

stubs.ocrText = PENNDOT_OCR;
r = h.ocrScanByFilename_('msg-mc-4', '1014406225-036.jpg', true);
check('PennDOT scan reads "First-Class Mail" (PRESORTED FIRST CLASS)',
  r.mailClass === 'First-Class Mail' && r.isJunk === false);

stubs.ocrText = NAVY_FEDERAL_OCR;
r = h.ocrScanByFilename_('msg-mc-5', '1014418831-036.jpg', true);
check('Navy Federal scan reads "First-Class Mail" (PRE-SORTED FIRST CLASS)',
  r.mailClass === 'First-Class Mail' && r.isJunk === false);

stubs.ocrText = CVS_OCR;
r = h.ocrScanByFilename_('msg-mc-6', '2125815968-036.jpg', true);
check('CVS scan still reads "USPS Marketing Mail" (PRSRT STO)',
  r.mailClass === 'USPS Marketing Mail' && r.isJunk === true);

// The digest card shows the class from the OCR hint alone: the digest
// parse contributes nothing for these pieces (no indicia text in the
// digest HTML).
function cardFor(messageId, piece) {
  const digest = { counts: { mailpieces: 1 }, mailpieces: [piece] };
  h.identifyUnnamedScans_(messageId, digest);
  return h.buildDigestCard_(digest, { messageId: messageId, subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
}
function unnamedPiece(scanFilename) {
  return {
    senderName: 'Envelope Scan #1', isRealScan: true, hasExplicitSender: false,
    scanFilename: scanFilename, imageDataUrl: '', returnAddress: '',
    isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
  };
}

stubs.ocrText = MONITOR_DATA_OCR;
let card = cardFor('msg-mc-card-1', unnamedPiece('2119620060-036.jpg'));
check('digest card shows "First-Class Mail." for the Monitor Data piece, from the OCR text alone',
  allText(card).indexOf('First-Class Mail.') !== -1);

stubs.ocrText = AMAZON_OCR;
card = cardFor('msg-mc-card-2', unnamedPiece('2125774154-036.jpg'));
check('digest card shows "First-Class Mail." for the Amazon piece, from the OCR text alone',
  allText(card).indexOf('First-Class Mail.') !== -1);

// The Dec 18 digest names its Capital One scan via a campaign FROM
// heading, so the piece arrives named with no class — the open read
// covers it (OCR only, no Gemini identify) and the card still shows
// the class. The digest-given name is kept as-is.
stubs.ocrText = CAPITAL_ONE_OCR;
card = cardFor('msg-mc-card-3', {
  senderName: 'Capital One', isRealScan: true, hasExplicitSender: true,
  scanFilename: '2124340221-036.jpg', imageDataUrl: '', returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
});
check('digest card shows "USPS Marketing Mail." for the named Capital One piece, from the OCR text alone',
  allText(card).indexOf('USPS Marketing Mail.') !== -1);
check('digest card keeps the digest-given name for the named Capital One piece',
  allText(card).indexOf('Capital One') !== -1);
check('digest card shows no JUNK indicator and no Current Resident note',
  allText(card).indexOf('JUNK') === -1 &&
  allText(card).indexOf('or Current Resident') === -1);

// The Jul 6 BlueCross BlueShield permit imprint prints the class
// itself ("MARKETING MAIL") — no PRST STD on the envelope — and the
// MKTG/MKT abbreviations are the same DMM 202.3.5 marking.
check('"MARKETING MAIL" permit imprint reads "USPS Marketing Mail"',
  h.detectJunkIndicia_(BCBS_OCR).mailClass === 'USPS Marketing Mail' &&
  h.detectJunkIndicia_(BCBS_OCR).isJunk === true &&
  h.detectJunkIndicia_(BCBS_OCR).isPrstStd === true);
check('"PRSRT MKTG" and "PRSRT MKT" read "USPS Marketing Mail"',
  h.detectJunkIndicia_('PRSRT MKTG\nU.S. POSTAGE PAID').mailClass === 'USPS Marketing Mail' &&
  h.detectJunkIndicia_('PRSRT MKT\nU.S. POSTAGE PAID').mailClass === 'USPS Marketing Mail');

stubs.ocrText = BCBS_OCR;
r = h.ocrScanByFilename_('msg-mc-7', '1006899445-036.jpg', false);
check('BlueCross BlueShield scan reads "USPS Marketing Mail" (MARKETING MAIL imprint)',
  r.mailClass === 'USPS Marketing Mail' && r.isJunk === true && r.isPrstStd === true);

// The digest names this piece only through the envelope print, so the
// card check uses the named piece (OCR only, no Gemini identify) —
// the class lands from the OCR text alone.
stubs.ocrText = BCBS_OCR;
card = cardFor('msg-mc-card-4', {
  senderName: 'BlueCross BlueShield Federal Employee Program', isRealScan: true, hasExplicitSender: true,
  scanFilename: '1006899445-036.jpg', imageDataUrl: '', returnAddress: 'PO Box 890062, Camp Hill, PA 17089-0062',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
});
check('digest card shows "USPS Marketing Mail." for the BlueCross BlueShield piece, from the OCR text alone',
  allText(card).indexOf('USPS Marketing Mail.') !== -1);

// A stale cached entry — written before the detector knew the
// "MARKETING MAIL" marking — re-derives its class from the cached
// text instead of showing no label until the 6-hour cache expires.
stubs.userCache.put('DU_OCR_msg-mc-cache-1_1006899445-036.jpg', JSON.stringify({
  text: BCBS_OCR,
  returnAddress: 'PO Box 890062, Camp Hill, PA 17089-0062',
  matchedSender: 'BlueCross BlueShield Federal Employee Program',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false,
  junkReasons: [], mailClass: '',
}));
r = h.ocrScanByFilename_('msg-mc-cache-1', '1006899445-036.jpg', false);
check('a stale cached entry re-derives "USPS Marketing Mail" from its cached text',
  r.mailClass === 'USPS Marketing Mail' && r.isJunk === true && r.fromCache === true &&
  h.getOcrCache_('msg-mc-cache-1', '1006899445-036.jpg').mailClass === 'USPS Marketing Mail');

// Dec 31, 2026: the AEP Energy IMI block prints "FIRST-CLASS" vertically,
// apart from "US POSTAGE" — Drive OCR linearizes it onto its own line, so
// the bare form plus "US POSTAGE" reads First-Class. A "first-class"
// slogan with no "US POSTAGE" does not flag.
const AEP_OCR = [
  'AEP Energy',
  'PO Box 340',
  'Zelienople, PA 16063-2300',
  'US POSTAGE',
  'FIRST-CLASS',
  'ZIP 17815',
  '$ 000.78',
  '02 7P',
  '0008038474 AUG 05 2026',
  'Alex Morgan',
  'Apt 4',
  '123 Main St',
  'Springfield IL 62701-1234',
].join('\n');
stubs.ocrText = AEP_OCR;
r = h.ocrScanByFilename_('msg-mc-aep', '1012736264-036.jpg', true);
check('AEP Energy scan reads "First-Class Mail" (vertical FIRST-CLASS indicia)',
  r.mailClass === 'First-Class Mail' && r.isJunk === false);
check('a bare "FIRST-CLASS" with no "US POSTAGE" does not flag',
  h.detectJunkIndicia_('First-class service, second to none').mailClass === '');

// Dec 31, 2026: the Embrace Dermatology piece is Certified Mail — the
// banner reads "CERTIFIED MAIL" and the postage block "FCM LETTER".
// Certified is a service on First-Class Mail, not a class of its own:
// the piece reads its class plus "Certified Mail".
const EMBRACE_OCR = [
  'CERTIFIED MAIL',
  '9589 0710 5270 3756 2584 54',
  'Retail',
  'U.S. POSTAGE PAID',
  'FCM LETTER',
  'SPRING HOUSE, PA 19477',
  'JUL 31, 2026',
  '$11.02',
  'Embrace Dermatology & Aesthetics',
  '123 Chestnut Street Suite 300',
  'Philadelphia, PA 19106',
  'Alex Morgan',
  'Apt 4',
  '123 Main St',
  'Springfield IL 62701-1234',
].join('\n');
check('"FCM LETTER" alone reads "First-Class Mail"',
  h.detectJunkIndicia_('FCM LETTER').mailClass === 'First-Class Mail');
check('"CERTIFIED MAIL" alone reads "Certified Mail"',
  h.detectJunkIndicia_('CERTIFIED MAIL').mailClass === 'Certified Mail' &&
  h.detectJunkIndicia_('CERTIFIED MAIL').isCertified === true);
stubs.ocrText = EMBRACE_OCR;
r = h.ocrScanByFilename_('msg-mc-embrace', '1011482571-036.jpg', true);
check('Embrace scan reads "First-Class Mail; Certified Mail" (FCM + CERTIFIED MAIL)',
  r.mailClass === 'First-Class Mail; Certified Mail' && r.isJunk === false);
stubs.ocrText = EMBRACE_OCR;
card = cardFor('msg-mc-card-embrace', {
  senderName: 'Embrace Dermatology & Aesthetics', isRealScan: true, hasExplicitSender: true,
  scanFilename: '1011482571-036.jpg', imageDataUrl: '', returnAddress: '123 Chestnut Street Suite 300, Philadelphia, PA 19106',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
});
check('digest card shows "First-Class Mail; Certified Mail." for the Embrace piece, from the OCR text alone',
  allText(card).indexOf('First-Class Mail; Certified Mail.') !== -1);

finish('every real scan shows its mail class');
