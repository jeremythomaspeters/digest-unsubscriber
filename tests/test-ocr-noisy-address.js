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
stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = { companyName: 'Capital One' };
const card = h.handleOptOutClick({
  parameters: { messageId: 'msg-noisy-1', scanFilename: '2124340221-036.jpg', senderName: 'Envelope Scan #1', hasExplicitSender: 'false', isRealScan: 'true' },
}).navigation.pushed;
const text = allText(card);
check('opt-out card shows the OCR address', text.indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);
check('opt-out card does not say the address was not found', text.indexOf('Not found in the digest text') === -1);
check('opt-out card uses the AI-identified sender name', card.header && card.header.title === 'Opt Out: Capital One');

finish('noisy OCR return address');
