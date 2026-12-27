// Unnamed scans are identified when the digest opens, not on the
// Opt out tap: the digest never names a real scan (its HTML has no
// FROM heading for one — checked against the real Nov 20, 2026 digest,
// which has zero "FROM:" occurrences and no indicia text at all), so
// the name, the return address, and the junk indicia live only in the
// envelope image. The Community Ambulance Association of Springfield piece
// in that digest showed no name at all above its scan. OCR +
// identification run once per scan and cache for 6 hours, so repeat
// opens are free; at most 5 scans per open, so a big digest cannot
// stall the card render.
// Run with: node tests/test-auto-identify-unnamed-scans.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

const AMBULANCE_OCR = 'COMMUNITY AMBULANCE\nASSOCIATION OF SPRINGFIELD\n1414 E. BUTLER PIKE - PO BOX 119\nSPRINGFIELD, IL 62701\nNON-PROFIT\nU.S. POSTAGE PAID\nMS JANE DOE\nOr Current Resident\n123 MAIN ST # 4\nSPRINGFIELD, IL 62701-1234';

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('AMBULANCE') !== -1) return { companyName: 'Community Ambulance Association of Springfield' };
  return null;
};
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1031584434-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000001-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000002-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000003-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000004-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000005-036.jpg', copyBlob: () => ({}) },
    { getName: () => '900000000006-036.jpg', copyBlob: () => ({}) },
  ],
};

function unnamedDigest(filenames, messageId) {
  return {
    counts: { mailpieces: filenames.length },
    mailpieces: filenames.map((f) => ({
      senderName: 'Envelope Scan #1', isRealScan: true, hasExplicitSender: false,
      scanFilename: f, imageDataUrl: '', returnAddress: '', isJunk: false,
      isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [],
    })),
  };
}

// One unnamed scan: the name, the return address, and the junk flags
// land in the cache, and the digest card then shows them.
stubs.ocrText = AMBULANCE_OCR;
stubs.driveCreateCalls = 0;
h.identifyUnnamedScans_('msg-ai-1', unnamedDigest(['1031584434-036.jpg']));
const hint = h.getOcrSenderHint_('msg-ai-1', '1031584434-036.jpg');
check('auto-identify names the ambulance scan',
  hint && hint.senderName === 'Community Ambulance Association of Springfield');
check('auto-identify caches the junk flags too',
  hint && hint.isJunk === true && hint.isNonprofit === true &&
  hint.junkReasons.indexOf('Nonprofit (Marketing Mail)') !== -1);
check('auto-identify caches the return address (P.O. Box preferred)',
  hint && hint.returnAddress === 'PO BOX 119, SPRINGFIELD, IL 62701');
check('auto-identify ran one Drive OCR for the one scan', stubs.driveCreateCalls === 1);
const card = h.buildDigestCard_(unnamedDigest(['1031584434-036.jpg']), { messageId: 'msg-ai-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('digest card shows the auto-identified name above the scan',
  allText(card).indexOf('Community Ambulance Association of Springfield') !== -1);
check('digest card shows the nonprofit JUNK badge for the scan',
  allText(card).indexOf('JUNK') !== -1 &&
  allText(card).indexOf('Nonprofit (Marketing Mail)') !== -1);

// Repeat opens are free: the cache answers, no Drive call.
stubs.driveCreateCalls = 0;
h.identifyUnnamedScans_('msg-ai-1', unnamedDigest(['1031584434-036.jpg']));
check('repeat open reuses the cache, no Drive call', stubs.driveCreateCalls === 0);

// At most 5 scans per open.
stubs.ocrText = 'Some mailer\nPRST STD';
stubs.driveCreateCalls = 0;
h.identifyUnnamedScans_('msg-ai-2', unnamedDigest([
  '900000000001-036.jpg', '900000000002-036.jpg', '900000000003-036.jpg',
  '900000000004-036.jpg', '900000000005-036.jpg', '900000000006-036.jpg',
]));
check('six unnamed scans attempt at most five OCR runs', stubs.driveCreateCalls === 5);

// Named scans and campaign pieces are skipped.
stubs.driveCreateCalls = 0;
h.identifyUnnamedScans_('msg-ai-3', {
  counts: { mailpieces: 2 },
  mailpieces: [
    { senderName: 'GIANT', isRealScan: true, hasExplicitSender: true, scanFilename: '900000000001-036.jpg', imageDataUrl: '', returnAddress: '', isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [] },
    { senderName: 'AARP', isRealScan: false, hasExplicitSender: true, scanFilename: '', imageDataUrl: '', returnAddress: '', isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [] },
  ],
});
check('named scans and campaign pieces are not OCRed', stubs.driveCreateCalls === 0);

// No API key: Gemini cannot run, but the fallback reads the name off
// the envelope itself, so the name still lands — only the email lookup
// needs the key. The junk flags still land too.
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.ocrText = AMBULANCE_OCR;
stubs.driveCreateCalls = 0;
h.identifyUnnamedScans_('msg-ai-4', unnamedDigest(['1031584434-036.jpg']));
const noKeyHint = h.getOcrSenderHint_('msg-ai-4', '1031584434-036.jpg');
check('without a key the name comes from the return address block',
  noKeyHint && noKeyHint.senderName === 'Community Ambulance Association of Springfield');
check('without a key the junk flags still land',
  noKeyHint && noKeyHint.isJunk === true && noKeyHint.isNonprofit === true);
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

finish('unnamed scans are identified when the digest opens');
