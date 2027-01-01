// Noisy OCR return address — envelope background print (repeated
// CONGRATS! on the Dec 24 Capital One scan) lands between the street /
// P.O. Box and the city/state/ZIP, so the single-pattern address match
// finds nothing. The OCR path falls back to finding the two parts
// separately. Fixture is modeled on that scan's structure; the
// recipient name and street are synthetic.
//
// Run with: node tests/test-ocr-noisy-address.js
const h = require('./harness');
const { check, finish, allText, stubs } = h;

const NOISY_SCAN =
  'CAPITAL ONE\n' +
  'P.O. Box 85149\n' +
  '5!\n' +
  'Richmond, VA 23295-0001\n' +
  'CONGRATS!\nCONGRATS!\nCONGRATS!\n' +
  'PRESORTED STANDARD\nU.S. POSTAGE PAID CAPITAL ONE\n' +
  'Apply by 01/07/27 for this pre-qualified offer\n' +
  '999 Oak Avenue\n' +
  'GRATS ADOL CONGRATS!\n' +
  'Springfield, IL 62701\n' +
  'CONGRATS!\nCONGRATS!\n';

const STREET_ONLY_SCAN =
  'ACME WIDGETS\n' +
  '999 Oak Avenue\n' +
  'CONGRATS!\nGRATS!\nCON\n' +
  'Springfield, IL 62701\n' +
  'CONGRATS!\n';

// Direct extraction: the P.O. Box pair wins over the recipient street pair.
check('noisy scan finds the P.O. Box return address',
  h.extractReturnAddressFromOcrText_(NOISY_SCAN) === 'P.O. Box 85149, Richmond, VA 23295-0001');
check('street-only noisy scan finds the street address',
  h.extractReturnAddressFromOcrText_(STREET_ONLY_SCAN) === '999 Oak Avenue, Springfield, IL 62701');
check('clean address still works through the direct pattern',
  h.extractReturnAddressFromOcrText_('P.O. Box 85149, Richmond, VA 23295-0001') === 'P.O. Box 85149, Richmond, VA 23295-0001');
check('pure background print finds no address',
  h.extractReturnAddressFromOcrText_('CONGRATS!\nCONGRATS!\nCONGRATS!\n') === '');

// End to end: tapping Opt out runs the OCR, and the opt-out card shows
// the address instead of "No address pattern found".
function fakeDigestMessage() {
  return {
    getAttachments: () => [
      { getName: () => '2124340221-036.jpg', copyBlob: () => ({}) },
    ],
  };
}
stubs.fakeMessage = fakeDigestMessage();
stubs.ocrText = NOISY_SCAN;
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = { companyName: 'Capital One' };
const card = h.handleOptOutClick({
  parameters: { messageId: 'msg-noisy-1', scanFilename: '2124340221-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true' },
}).navigation.pushed;
const text = allText(card);
check('opt-out card shows the OCR address', text.indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);
check('opt-out card does not say the address was not found', text.indexOf('Not found in the digest text') === -1);
check('opt-out card uses the AI-identified sender name', card.header && card.header.title === 'Opt Out: Capital One');

// Jan 1, 2027 envelope: sender P.O. Box in St. Louis, recipient
// street address below it. The return-city line is OCR-garbled (state
// read as M0, zero for O) or dropped entirely, so the city pattern
// cannot match it — the old code ran its 240-char window forward past
// the recipient's street anchor and paired the sender's P.O. Box with
// the recipient's city. The city search must stop at the next address
// anchor, and the answer is blank rather than the recipient's address.
const ST_LOUIS_CLEAN_SCAN =
  'A-10 085\n' +
  'P.O. BOX 790447\n' +
  'ST. LOUIS, MO 63179\n' +
  'FIRST-CLASS MAIL PRESORTED\nU.S. POSTAGE PAID SERVICE CENTER\n' +
  'ALEX MORGAN\n' +
  '123 Main St\n' +
  'APT 4\n' +
  'Springfield, IL 62701\n';
const ST_LOUIS_GARBLED_SCAN = ST_LOUIS_CLEAN_SCAN.replace('ST. LOUIS, MO 63179', 'ST. LOUIS, M0 63179');
const ST_LOUIS_DROPPED_SCAN = ST_LOUIS_CLEAN_SCAN.replace('ST. LOUIS, MO 63179\n', '');

check('clean St. Louis scan finds the sender return address',
  h.extractReturnAddressFromOcrText_(ST_LOUIS_CLEAN_SCAN) === 'P.O. BOX 790447, ST. LOUIS, MO 63179');
check('garbled return-city line never pairs the box with the recipient city',
  h.extractReturnAddressFromOcrText_(ST_LOUIS_GARBLED_SCAN) === '');
check('dropped return-city line never pairs the box with the recipient city',
  h.extractReturnAddressFromOcrText_(ST_LOUIS_DROPPED_SCAN) === '');

// End to end: the garbled scan names no sender, so the unnamed card
// opens — and it shows no return address at all rather than the
// recipient's city as the sender's.
stubs.ocrText = ST_LOUIS_GARBLED_SCAN;
stubs.identifyReply = null;
const unnamedCard = h.handleOptOutClick({
  parameters: { messageId: 'msg-garbled-1', scanFilename: '2124340221-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true' },
}).navigation.pushed;
const unnamedText = allText(unnamedCard);
check('garbled scan opens the unnamed card', unnamedCard.header && unnamedCard.header.title === 'Opt Out: Unnamed Envelope Scan');
check('unnamed card shows no return address line', unnamedText.indexOf('Return address from the envelope') === -1);
check('unnamed card never shows the recipient city as the return address', unnamedText.indexOf('Springfield, IL 62701') === -1);

finish('noisy OCR return address');
