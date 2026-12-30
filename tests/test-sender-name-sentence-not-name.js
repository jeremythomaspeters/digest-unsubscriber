// A sender name must not grow into the envelope's headline: the Dec 26,
// 2026 digest (message id 1a2b2724715fc873, scan 2125815968-036.jpg) shows
// its CVS Pharmacy flat as "Cvs Pharmacy Is Here for You" instead of
// "CVS Pharmacy". Gemini is not the culprit — the add-on's exact identify
// prompt against the exact OCR text returns {"companyName": "CVS
// Pharmacy"} live. The culprit is extendSenderNameFromOcrText_: the line
// "Your local CVS Pharmacy is here for you" supplies "is here for you"
// after the name, and none of those words is in the postage stoplist.
// Worse, the extension runs twice (identifyOcrSender_ and the fresh path
// of ocrScanByFilename_), adding up to 3 words per pass — that is how all
// four words got in despite the 3-word cap. The fix: a sentence-word
// stoplist gates the first word after the name (a sentence word means
// the line is a headline and grows nothing), and a word already in the
// name is never appended again — the Dec 26 Amazon scans print
// "Amazon.com Amazon.com" on one line (Drive OCR, verified Dec 27,
// 2026), and Gemini returns the single "Amazon.com" live, so the
// doubling on the card is the extension appending the duplicate.
// "OF" stays allowed ("Bureau of Driver Licensing", "Association of
// Ambler") and so does "NEW" ("New Balance"); the postage stoplist, the
// 3-word cap, and the headline guard are unchanged, and Navy Federal
// still grows back to its full name.
// Run with: node tests/test-sender-name-sentence-not-name.js
const h = require('./harness');
const { check, finish, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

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

// Drive OCR's exact text for the Dec 26 Amazon scans (2125774154-036.jpg
// and 2125774156-036.jpg): the return block prints the name twice.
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

// Drive OCR's exact text for the Aug 20 Navy Federal scan
// (1014418831-036.jpg) — the growth that must keep working.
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

check('a headline sentence never grows the name',
  h.extendSenderNameFromOcrText_('CVS Pharmacy', CVS_OCR) === 'CVS Pharmacy' &&
  h.extendSenderNameFromOcrText_('CVS Pharmacy', 'Your local CVS Pharmacy is here for you') === 'CVS Pharmacy' &&
  h.extendSenderNameFromOcrText_('Acme', 'Your local ACME is here for you') === 'Acme' &&
  h.extendSenderNameFromOcrText_('Acme', 'ACME is here for you') === 'Acme');
check('sentence words block growth, name words do not',
  h.isSentenceWord_('IS') === true
  && h.isSentenceWord_('HERE') === true
  && h.isSentenceWord_('YOU') === true
  && h.isSentenceWord_('YOUR') === true
  && h.isSentenceWord_('WITH') === true
  && h.isSentenceWord_('FOR') === true
  && h.isSentenceWord_('OF') === false
  && h.isSentenceWord_('NEW') === false
  && h.isSentenceWord_('CREDIT') === false
  && h.isSentenceWord_('UNION') === false);
check('"of" still allows same-line growth',
  h.extendSenderNameFromOcrText_('Bureau', PENNDOT_OCR) === 'Bureau of Driver Licensing');
check('a duplicate word is never appended',
  h.extendSenderNameFromOcrText_('Amazon.com', AMAZON_OCR) === 'Amazon.com' &&
  h.extendSenderNameFromOcrText_('Amazon.com', 'Amazon.com Amazon.com') === 'Amazon.com');
check('the full-name growth still works',
  h.extendSenderNameFromOcrText_('Navy Federal', NAVY_FEDERAL_OCR) === 'Navy Federal Credit Union');

// The user's own name never grows a sender name: the Dec 26 digest's
// second Amazon piece read "Amazon.com Jeremy Peters" in the live
// add-on — the extension ran on the full OCR text, and the delivery
// address sits in it. The extension now runs on the text with the
// user's details removed, the same redaction the Gemini calls already
// get — and the sender's own print is never the user's details, so
// Navy Federal still grows back to its full name.
check('extension on redacted text never grows the user\'s name',
  h.extendSenderNameFromOcrText_('Amazon.com', h.redactOwnDetailsPerLine_('Amazon.com ALEX MORGAN\n123 MAIN ST APT 4 SPRINGFIELD IL 62701')) === 'Amazon.com' &&
  h.extendSenderNameFromOcrText_('Amazon.com', 'Amazon.com ALEX MORGAN') === 'Amazon.com Alex Morgan' &&
  h.extendSenderNameFromOcrText_('Navy Federal', h.redactOwnDetailsPerLine_(NAVY_FEDERAL_OCR)) === 'Navy Federal Credit Union');

// Identification itself never returns the user's name grown onto the
// sender, either: Gemini says "Amazon.com", and the extension used to
// run on the full text after it.
stubs.identifyReply = () => ({ companyName: 'Amazon.com' });
check('identification never returns the user\'s name grown onto the sender',
  h.identifyOcrSender_('Amazon.com ALEX MORGAN\n123 MAIN ST APT 4 SPRINGFIELD IL 62701') === 'Amazon.com');

// End to end, fresh scan: Gemini returns "CVS Pharmacy" (as live), and
// the name stays exactly that through BOTH extension passes —
// identifyOcrSender_ and the fresh path of ocrScanByFilename_.
stubs.identifyReply = () => ({ companyName: 'CVS Pharmacy' });
stubs.ocrText = CVS_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '2125815968-036.jpg', copyBlob: () => ({}) },
  ],
};
const fresh = h.ocrScanByFilename_('msg-cvs-1', '2125815968-036.jpg', true);
check('fresh CVS scan stays "CVS Pharmacy" through both passes',
  fresh.matchedSender === 'CVS Pharmacy');
check('fresh CVS scan reads the return address off the scan',
  fresh.returnAddress.indexOf('One CVS Drive') !== -1);
check('fresh CVS scan flags the PRSRT STO indicia as USPS Marketing Mail',
  fresh.isPrstStd === true && fresh.junkReasons.indexOf('USPS Marketing Mail') !== -1);

// The cached path: a cached "CVS Pharmacy" is not re-grown on reopen,
// and no Drive OCR runs for it.
stubs.userCache._store.set('DU_OCR_msg-cvs-2_2125815968-036.jpg', JSON.stringify({
  text: CVS_OCR,
  returnAddress: 'One CVS Drive, Woonsocket, RI 02896-0811',
  matchedSender: 'CVS Pharmacy',
  isJunk: true, isCurrentResident: false, isPrstStd: true, isNonprofit: false,
  junkReasons: ['USPS Marketing Mail'],
}));
stubs.driveCreateCalls = 0;
const reopened = h.ocrScanByFilename_('msg-cvs-2', '2125815968-036.jpg', true);
check('cached CVS name stays "CVS Pharmacy" on reopen, no Drive OCR',
  reopened.matchedSender === 'CVS Pharmacy' && stubs.driveCreateCalls === 0);

// A stale cached name a headline grew ("Cvs Pharmacy Is Here for You"
// — the name as it showed before the sentence-word fix) is
// re-identified on reopen the way a short, overlong, or recipient name
// is, instead of lingering until the 6-hour cache expires.
stubs.userCache._store.set('DU_OCR_msg-cvs-3_2125815968-036.jpg', JSON.stringify({
  text: CVS_OCR,
  returnAddress: 'One CVS Drive, Woonsocket, RI 02896-0811',
  matchedSender: 'Cvs Pharmacy Is Here for You',
  isJunk: true, isCurrentResident: false, isPrstStd: true, isNonprofit: false,
  junkReasons: ['USPS Marketing Mail'],
}));
stubs.driveCreateCalls = 0;
const restale = h.ocrScanByFilename_('msg-cvs-3', '2125815968-036.jpg', true);
check('stale headline-grown name re-identifies to "CVS Pharmacy" on reopen',
  h.nameHasSentenceWord_('Cvs Pharmacy Is Here for You') === true &&
  h.nameHasSentenceWord_('CVS Pharmacy') === false &&
  restale.matchedSender === 'CVS Pharmacy' && stubs.driveCreateCalls === 0);

// A doubled name is a stale bad name too: the Dec 26 digest still
// shows "Amazon.com Amazon.com" because the cached doubled name is none
// of the re-identify triggers. Only an exact repetition of the whole
// name triggers — a legit name that merely repeats one word inside it
// ("Toys Toys R Us") does not.
check('isDoubledName_ fires only on an exact repetition of the whole name',
  h.isDoubledName_('Amazon.com Amazon.com') === true &&
  h.isDoubledName_('AARP AARP') === true &&
  h.isDoubledName_('New York New York') === true &&
  h.isDoubledName_('Amazon.com') === false &&
  h.isDoubledName_('Community Ambulance Association of Ambler') === false &&
  h.isDoubledName_('Toys Toys R Us') === false &&
  h.isDoubledName_('') === false);
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('Amazon') !== -1) return { companyName: 'Amazon.com' };
  return { companyName: 'CVS Pharmacy' };
};
stubs.ocrText = AMAZON_OCR;
stubs.userCache._store.set('DU_OCR_msg-cvs-4_2125774154-036.jpg', JSON.stringify({
  text: AMAZON_OCR,
  returnAddress: '7197 white oak ave, Reseda, CA 91335',
  matchedSender: 'Amazon.com Amazon.com',
  isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false,
  junkReasons: [], mailClass: 'First-Class Mail',
}));
stubs.driveCreateCalls = 0;
const redoubled = h.ocrScanByFilename_('msg-cvs-4', '2125774154-036.jpg', true);
check('stale doubled name re-identifies to "Amazon.com" on reopen, no Drive OCR',
  redoubled.matchedSender === 'Amazon.com' && stubs.driveCreateCalls === 0);

finish('a headline sentence is not a sender name');
