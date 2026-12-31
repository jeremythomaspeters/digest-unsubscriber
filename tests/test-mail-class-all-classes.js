// Every remaining USPS mail class reads from its DMM 202.3 basic
// marking (Notice 123, effective Oct 4, 2026, lists the classes; DMM
// 202.3 gives the wording printed on the piece):
// - "Priority Mail Express" — "PRIORITY MAIL EXPRESS" (DMM 202.3.3.1);
//   "EXPRESS MAIL" is the pre-2013 name of the same service.
// - "Priority Mail" — "PRIORITY MAIL" (DMM 202.3.3.2).
// - "USPS Ground Advantage" — "USPS GROUND ADVANTAGE" (DMM 202.3.6.1);
//   a bare "GROUND ADVANTAGE" reads the same way (the "USPS" is often
//   the eagle logo, which OCR does not read as text).
// - "Parcel Select", "USPS Connect Local", "Bound Printed Matter",
//   "Media Mail", "Library Mail" (DMM 202.3.7.1); BPM also "BPM"
//   (202.3.7.4); "PARCEL SELECT LIGHTWEIGHT" reads as Parcel Select;
//   "USPS CONNECT LOCAL MAIL" reads as USPS Connect Local.
// - "Periodicals" — "Periodicals Postage Paid at..." or the word
//   "Periodicals" (DMM 207.3.6.2).
// - Heavy Printed Matter is a Marketing Mail price (DMM 202.3.5.1a.6-7,
//   July 12, 2026), so it reads as its class: "USPS Marketing Mail",
//   and "Nonprofit Heavy Printed Matter" reads "Nonprofit".
// New classes are labels, not junk reasons. One piece, one class:
// first match wins, most specific first — "PRIORITY MAIL EXPRESS"
// contains "PRIORITY MAIL", so Express is checked first. A Periodicals
// host can carry an enclosure marking ("First-Class Mail Enclosed",
// "USPS Marketing Mail Enclosed") for the enclosure, not the host, so
// those phrases are stripped before the class is read.
// Not covered: Alaska Bypass Service (its DMM 202.3.7.6 marking section
// was deleted July 2025 and no verified wording for the piece was
// found) and the international classes (their US markings appear on
// outbound mail; inbound mail bears foreign postage).
// OCR texts here are realistic reconstructions of the markings, not
// Drive OCR output from real scans. Fictional identity throughout.
// Run with: node tests/test-mail-class-all-classes.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = () => null;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '3100000001-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000002-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000003-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000004-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000005-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000006-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000007-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000008-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000009-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000010-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000011-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000012-036.jpg', copyBlob: () => ({}) },
    { getName: () => '3100000013-036.jpg', copyBlob: () => ({}) },
  ],
};

const ADDR = ['Alex Morgan', 'Apt 4', '123 Main St', 'Springfield IL 62701-1234'];
function scan(lines) { return lines.concat(ADDR).join('\n'); }

stubs.ocrText = scan(['US POSTAGE', 'PRIORITY MAIL', '$ 9.85', '02 7P', '0001234567 AUG 12 2026']);
let r = h.ocrScanByFilename_('msg-ac-pm', '3100000001-036.jpg', true);
check('Priority Mail scan reads "Priority Mail", not junk',
  r.mailClass === 'Priority Mail' && r.isJunk === false);

stubs.ocrText = scan(['PRIORITY MAIL EXPRESS', 'EE123456785US', 'US POSTAGE PAID', '$32.10']);
r = h.ocrScanByFilename_('msg-ac-pme', '3100000002-036.jpg', true);
check('Priority Mail Express scan reads "Priority Mail Express", not junk',
  r.mailClass === 'Priority Mail Express' && r.isJunk === false);
check('"PRIORITY MAIL EXPRESS" never reads as "Priority Mail"',
  h.detectJunkIndicia_('PRIORITY MAIL EXPRESS\nUS POSTAGE PAID').mailClass === 'Priority Mail Express' &&
  h.detectJunkIndicia_('PRIORITY MAIL EXPRESS\nUS POSTAGE PAID').isPriorityMail === false);

stubs.ocrText = scan(['EXPRESS MAIL', 'EE123456785US', 'US POSTAGE PAID']);
r = h.ocrScanByFilename_('msg-ac-em', '3100000003-036.jpg', true);
check('"EXPRESS MAIL" (pre-2013 name) reads "Priority Mail Express"',
  r.mailClass === 'Priority Mail Express' && r.isJunk === false);

stubs.ocrText = scan(['US POSTAGE', 'USPS GROUND ADVANTAGE', '$ 5.75', '02 7P', '0001234567 AUG 12 2026']);
r = h.ocrScanByFilename_('msg-ac-ga', '3100000004-036.jpg', true);
check('USPS Ground Advantage scan reads "USPS Ground Advantage", not junk',
  r.mailClass === 'USPS Ground Advantage' && r.isJunk === false);
check('a bare "GROUND ADVANTAGE" reads "USPS Ground Advantage"',
  h.detectJunkIndicia_('GROUND ADVANTAGE\nU.S. POSTAGE PAID').mailClass === 'USPS Ground Advantage');

stubs.ocrText = scan(['MEDIA MAIL', 'U.S. POSTAGE PAID', 'Springfield, IL', 'Permit No. 42']);
r = h.ocrScanByFilename_('msg-ac-mm', '3100000005-036.jpg', true);
check('Media Mail scan reads "Media Mail", not junk',
  r.mailClass === 'Media Mail' && r.isJunk === false);

stubs.ocrText = scan(['LIBRARY MAIL', 'U.S. POSTAGE PAID', 'Springfield, IL', 'Permit No. 7']);
r = h.ocrScanByFilename_('msg-ac-lm', '3100000006-036.jpg', true);
check('Library Mail scan reads "Library Mail", not junk',
  r.mailClass === 'Library Mail' && r.isJunk === false);

stubs.ocrText = scan(['BOUND PRINTED MATTER', 'U.S. POSTAGE PAID', 'Springfield, IL', 'Permit No. 123']);
r = h.ocrScanByFilename_('msg-ac-bpm', '3100000007-036.jpg', true);
check('Bound Printed Matter scan reads "Bound Printed Matter", not junk',
  r.mailClass === 'Bound Printed Matter' && r.isJunk === false);
check('"BPM" reads "Bound Printed Matter"',
  h.detectJunkIndicia_('BPM\nU.S. POSTAGE PAID').mailClass === 'Bound Printed Matter');

stubs.ocrText = scan(['PARCEL SELECT', 'US POSTAGE PAID', '9400 1111 2222 3333 4444 55']);
r = h.ocrScanByFilename_('msg-ac-ps', '3100000008-036.jpg', true);
check('Parcel Select scan reads "Parcel Select", not junk',
  r.mailClass === 'Parcel Select' && r.isJunk === false);
check('"PARCEL SELECT LIGHTWEIGHT" reads "Parcel Select"',
  h.detectJunkIndicia_('PARCEL SELECT LIGHTWEIGHT\nUS POSTAGE PAID').mailClass === 'Parcel Select');

stubs.ocrText = scan(['USPS CONNECT LOCAL', 'USPS CONNECT LOCAL - 62701', 'US POSTAGE PAID']);
r = h.ocrScanByFilename_('msg-ac-cl', '3100000009-036.jpg', true);
check('USPS Connect Local scan reads "USPS Connect Local", not junk',
  r.mailClass === 'USPS Connect Local' && r.isJunk === false);
check('"USPS CONNECT LOCAL MAIL" reads "USPS Connect Local"',
  h.detectJunkIndicia_('USPS CONNECT LOCAL MAIL\nUS POSTAGE PAID').mailClass === 'USPS Connect Local');

stubs.ocrText = scan(['THE SPRINGFIELD REVIEW', 'Periodicals Postage Paid at Springfield, IL']);
r = h.ocrScanByFilename_('msg-ac-per', '3100000010-036.jpg', true);
check('Periodicals scan reads "Periodicals", not junk',
  r.mailClass === 'Periodicals' && r.isJunk === false);
check('a Periodicals host with a "First-Class Mail Enclosed" marking still reads "Periodicals"',
  h.detectJunkIndicia_('THE SPRINGFIELD REVIEW\nPeriodicals Postage Paid at Springfield, IL\nFirst-Class Mail Enclosed').mailClass === 'Periodicals');
check('a Periodicals host with a "USPS Marketing Mail Enclosed" marking still reads "Periodicals", not junk',
  h.detectJunkIndicia_('THE SPRINGFIELD REVIEW\nPeriodicals Postage Paid at Springfield, IL\nUSPS Marketing Mail Enclosed').mailClass === 'Periodicals' &&
  h.detectJunkIndicia_('THE SPRINGFIELD REVIEW\nPeriodicals Postage Paid at Springfield, IL\nUSPS Marketing Mail Enclosed').isJunk === false);
check('"First-Class Mail Enclosed" with no Periodicals host still reads "First-Class Mail"',
  h.detectJunkIndicia_('First-Class Mail Enclosed').mailClass === 'First-Class Mail');

// Heavy Printed Matter is a Marketing Mail price, so it reads as its
// class — and it is junk, like the other Marketing Mail markings.
stubs.ocrText = scan(['HEAVY PRINTED MATTER', 'U.S. POSTAGE PAID', 'Permit No. 88']);
r = h.ocrScanByFilename_('msg-ac-hpm', '3100000011-036.jpg', true);
check('Heavy Printed Matter scan reads "USPS Marketing Mail" and is junk',
  r.mailClass === 'USPS Marketing Mail' && r.isJunk === true);
check('"HPM" reads "USPS Marketing Mail"',
  h.detectJunkIndicia_('HPM\nU.S. POSTAGE PAID').mailClass === 'USPS Marketing Mail');

stubs.ocrText = scan(['NONPROFIT HEAVY PRINTED MATTER', 'U.S. POSTAGE PAID', 'Permit No. 88']);
r = h.ocrScanByFilename_('msg-ac-nhpm', '3100000012-036.jpg', true);
check('Nonprofit Heavy Printed Matter scan reads "Nonprofit" and is junk',
  r.mailClass === 'Nonprofit' && r.isJunk === true);
check('"NONPROFIT HPM" reads "Nonprofit"',
  h.detectJunkIndicia_('NONPROFIT HPM\nU.S. POSTAGE PAID').mailClass === 'Nonprofit');

// Certified Mail is available on Priority Mail too (USPS Certified Mail
// FAQ: eligible classes are First-Class Mail and Priority Mail), so a
// certified Priority piece reads both.
stubs.ocrText = scan(['CERTIFIED MAIL', 'PRIORITY MAIL', 'US POSTAGE PAID']);
r = h.ocrScanByFilename_('msg-ac-cpm', '3100000013-036.jpg', true);
check('certified Priority Mail scan reads "Priority Mail; Certified Mail"',
  r.mailClass === 'Priority Mail; Certified Mail' && r.isJunk === false);

// The digest card shows the class from the OCR text alone.
function cardFor(messageId, piece) {
  const digest = { counts: { mailpieces: 1 }, mailpieces: [piece] };
  h.identifyUnnamedScans_(messageId, digest);
  return h.buildDigestCard_(digest, { messageId: messageId, subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
}
function namedPiece(senderName, scanFilename) {
  return {
    senderName: senderName, isRealScan: true, hasExplicitSender: true,
    scanFilename: scanFilename, imageDataUrl: '', returnAddress: '',
    isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '',
  };
}

stubs.ocrText = scan(['US POSTAGE', 'PRIORITY MAIL', '$ 9.85']);
let card = cardFor('msg-ac-card-pm', namedPiece('Springfield Books', '3100000001-036.jpg'));
check('digest card shows "Priority Mail." for the Priority Mail piece, from the OCR text alone',
  allText(card).indexOf('Priority Mail.') !== -1);

stubs.ocrText = scan(['THE SPRINGFIELD REVIEW', 'Periodicals Postage Paid at Springfield, IL', 'First-Class Mail Enclosed']);
card = cardFor('msg-ac-card-per', namedPiece('The Springfield Review', '3100000010-036.jpg'));
check('digest card shows "Periodicals." for the Periodicals piece with a First-Class enclosure, from the OCR text alone',
  allText(card).indexOf('Periodicals.') !== -1 &&
  allText(card).indexOf('First-Class Mail.') === -1);

// One piece, one class: a Nonprofit indicia with a separate HEAVY
// PRINTED MATTER marking is Nonprofit (not "Nonprofit; USPS Marketing
// Mail"), and PRST STD with HEAVY PRINTED MATTER reads "USPS Marketing
// Mail" once, not twice.
check('a Nonprofit indicia with a separate HEAVY PRINTED MATTER marking reads "Nonprofit" once',
  h.detectJunkIndicia_('NON-PROFIT ORG\nHEAVY PRINTED MATTER\nU.S. POSTAGE PAID').mailClass === 'Nonprofit');
check('"PRST STD" with "HEAVY PRINTED MATTER" reads "USPS Marketing Mail" once, not twice',
  h.detectJunkIndicia_('PRST STD\nHEAVY PRINTED MATTER\nU.S. POSTAGE PAID').mailClass === 'USPS Marketing Mail');

finish('every USPS mail class reads from its marking');
