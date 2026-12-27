// Nonprofit indicia is a mail-class label, the same as PRST STD: nonprofit
// postage is a Marketing Mail rate, so "Non Profit Org" / "Non-Profit" on the
// envelope means USPS Marketing Mail, labelled "Nonprofit" (DMM 604.5.3.5a),
// and PRST STD is labelled "USPS Marketing Mail" (DMM 243.3.1.1, formerly
// Standard Mail). The two cases (Nov 20, 2026): Wissahickon Valley Public
// Library, "Non Profit Org U.S. POSTAGE PAID Ft Washington, PA Permit #51",
// and Community Ambulance Association of Springfield, "NON-PROFIT U.S.
// POSTAGE PAID" — the second also addressed "Or Current Resident", which
// adds no label (addressing is not a mail class). The indicia lives only in
// the envelope image, so this is caught on the OCR text, not the digest
// HTML. A bare word "nonprofit" in prose does not flag a piece, and
// Presorted First-Class still wins over the label.
// Run with: node tests/test-junk-nonprofit.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('Wissahickon') !== -1) return { companyName: 'Wissahickon Valley Public Library' };
  if (prompt.indexOf('AMBULANCE') !== -1) return { companyName: 'Community Ambulance Association of Springfield' };
  return null;
};
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1024384065-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1031584434-036.jpg', copyBlob: () => ({}) },
    { getName: () => '1024494624-036.jpg', copyBlob: () => ({}) },
  ],
};

const LIBRARY_OCR = 'Wissahickon Valley Public Library\n650 Skippack Pike\nBlue Bell, PA 19422\nNon Profit Org\nU.S. POSTAGE PAID\nFt Washington, PA\nPermit #51\nAlex Morgan\nApt 4\n123 Main St\nSpringfield IL 62701-1234';
const AMBULANCE_OCR = 'COMMUNITY AMBULANCE\nASSOCIATION OF SPRINGFIELD\n1414 E. BUTLER PIKE - PO BOX 119\nSPRINGFIELD, IL 62701\nNON-PROFIT\nU.S. POSTAGE PAID\nMS JANE DOE\nOr Current Resident\n123 MAIN ST # 4\nSPRINGFIELD, IL 62701-1234';

stubs.ocrText = LIBRARY_OCR;
let r = h.ocrScanByFilename_('msg-np-1', '1024384065-036.jpg', true);
check('library scan: Non Profit Org indicia is labelled Nonprofit',
  r.isJunk === true && r.isNonprofit === true &&
  r.junkReasons.indexOf('Nonprofit') !== -1);
check('library scan: sender identified from the OCR text',
  r.matchedSender === 'Wissahickon Valley Public Library');

stubs.ocrText = AMBULANCE_OCR;
r = h.ocrScanByFilename_('msg-np-2', '1031584434-036.jpg', true);
check('ambulance scan: Non-Profit indicia is labelled Nonprofit',
  r.isJunk === true && r.isNonprofit === true &&
  r.junkReasons.indexOf('Nonprofit') !== -1);
check('ambulance scan: "or Current Resident" adds no label reason',
  r.isCurrentResident === true &&
  r.junkReasons.indexOf('Addressed to "or Current Resident"') === -1);
check('ambulance scan: sender identified from the OCR text',
  r.matchedSender === 'Community Ambulance Association of Springfield');

stubs.ocrText = 'First National Bank\nP.O. Box 1500, Wilmington, DE 19899\nNon Profit Org\nU.S. POSTAGE PAID\nPRESORTED FIRST-CLASS';
r = h.ocrScanByFilename_('msg-np-3', '1024494624-036.jpg', true);
check('Presorted First-Class still wins over a nonprofit indicia', r.isJunk === false);

stubs.ocrText = 'Friends of the Park\nDonate to our nonprofit today and help keep the trails open.';
r = h.ocrScanByFilename_('msg-np-4', '1024384065-036.jpg', true);
check('a bare word "nonprofit" in prose does not flag a piece', r.isJunk === false);

stubs.ocrText = 'VALPAK\n8605 Largo Lakes Dr\nLargo, FL 33773\nPRST STD';
r = h.ocrScanByFilename_('msg-np-5', '1024384065-036.jpg', true);
check('PRST STD still flags as before',
  r.isJunk === true && r.junkReasons.indexOf('USPS Marketing Mail') !== -1);

// The digest card shows the cached nonprofit label: seed the cache
// for the sample digest's unnamed scan (778899001122-058.jpg) with the
// ambulance OCR result, the way an earlier tap would have left it.
stubs.userCache._store.set('DU_OCR_msg-np-2_778899001122-058.jpg', JSON.stringify({
  text: AMBULANCE_OCR,
  returnAddress: '1414 E. Butler Pike, Springfield, IL 62701',
  matchedSender: 'Community Ambulance Association of Springfield',
  isJunk: true, isCurrentResident: true, isPrstStd: false, isNonprofit: true,
  junkReasons: ['Nonprofit'],
}));
const digest = h.testParseDigestHtml();
const digestCard = h.buildDigestCard_(digest, { messageId: 'msg-np-2', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('digest card shows the nonprofit label from the cached OCR',
  allText(digestCard).indexOf('Nonprofit.') !== -1);
check('digest card shows USPS Marketing Mail for the PRST STD piece',
  allText(digestCard).indexOf('USPS Marketing Mail.') !== -1);
check('digest card shows no JUNK indicator anywhere',
  allText(digestCard).indexOf('JUNK') === -1);
check('digest card carries no Current Resident note',
  allText(digestCard).indexOf('or Current Resident') === -1);
check('digest card shows the OCR-identified sender name for the scan',
  allText(digestCard).indexOf('Community Ambulance Association of Springfield') !== -1);

finish('nonprofit indicia is a mail-class label');
