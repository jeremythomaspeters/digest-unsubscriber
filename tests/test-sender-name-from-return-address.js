// Gemini says "never guess" when the OCR text names no company, so a
// processing center never gets a name from it: the Jul 25, 2026 digest
// showed the Mail Processing Center scan (PO Box 600, Oaks, PA) with
// no name above it, just an Opt out button. The name is printed on the
// envelope itself, on the return-address block, so when Gemini returns
// nothing the add-on now falls back to the organization line above the
// return address.
// Run with: node tests/test-sender-name-from-return-address.js
const h = require('./harness');
const { check, finish, stubs } = h;

const MPC_OCR = [
  'MAIL PROCESSING CENTER',
  'Dept OPI001',
  'PO Box 600',
  'Oaks, PA 19456-0600',
  'Do Not Remit Payment to this Address',
  'Temp - Return Service Requested',
  'FIRST-CLASS',
  'ADDRESSEE:',
  'ALEX T MORGAN',
  '123 MAIN ST APT 4',
  'SPRINGFIELD IL 62701-1234',
  'PRESORTED',
  'FIRST-CLASS MAIL',
  'U.S. POSTAGE PAID',
  'DPCH',
].join('\n');

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701-1234');
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1010216764-036.jpg', copyBlob: () => ({}) },
  ],
};

// The return address was never the problem: the P.O. Box is found.
check('Mail Processing Center return address is the P.O. Box',
  h.extractReturnAddressFromOcrText_(MPC_OCR) === 'PO Box 600, Oaks, PA 19456-0600');

// The fallback reads the organization line above the return address,
// skipping the Dept line between the name and the box.
check('fallback names the Mail Processing Center',
  h.senderNameFromReturnAddress_(MPC_OCR) === 'Mail Processing Center');

// The fallback reads a two-line organization name, skipping the
// street line between the name and the P.O. Box on the same line.
check('fallback reads a two-line organization name',
  h.senderNameFromReturnAddress_([
    'COMMUNITY AMBULANCE',
    'ASSOCIATION OF SPRINGFIELD',
    '1414 E. BUTLER PIKE - PO BOX 119',
    'SPRINGFIELD, IL 62701',
  ].join('\n')) === 'Community Ambulance Association of Springfield');

// Small words stay lowercase inside a name.
check('title case keeps small words lowercase',
  h.toTitleCase_('ASSOCIATION OF SPRINGFIELD') === 'Association of Springfield');
check('title case of the processing center',
  h.toTitleCase_('MAIL PROCESSING CENTER') === 'Mail Processing Center');

// End to end: Gemini returns null, the card still gets a name.
stubs.identifyReply = () => ({ companyName: null });
stubs.ocrText = MPC_OCR;
stubs.driveCreateCalls = 0;
const fresh = h.ocrScanByFilename_('msg-mpc-1', '1010216764-036.jpg', true);
check('fresh OCR run names the sender from the return address',
  fresh.matchedSender === 'Mail Processing Center');
check('fresh OCR run keeps the P.O. Box return address',
  fresh.returnAddress === 'PO Box 600, Oaks, PA 19456-0600');

// Gemini's name still wins when it has one.
stubs.identifyReply = () => ({ companyName: 'Inspire Energy Holdings, LLC' });
stubs.ocrText = [
  'Inspire Energy Holdings, LLC',
  '24 Greenway Plaza Dr, Suite 610',
  'Houston, TX 77046',
].join('\n');
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1010216765-036.jpg', copyBlob: () => ({}) },
  ],
};
const geminiNamed = h.ocrScanByFilename_('msg-mpc-2', '1010216765-036.jpg', true);
check('Gemini name wins over the fallback',
  geminiNamed.matchedSender === 'Inspire Energy Holdings, LLC');

// A cached run that was never identified gets named on the next open,
// without a second Drive OCR.
stubs.identifyReply = () => ({ companyName: null });
stubs.ocrText = MPC_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1010216764-036.jpg', copyBlob: () => ({}) },
  ],
};
stubs.driveCreateCalls = 0;
h.ocrScanByFilename_('msg-mpc-3', '1010216764-036.jpg', false);
const callsAfterFirst = stubs.driveCreateCalls;
const cached = h.ocrScanByFilename_('msg-mpc-3', '1010216764-036.jpg', true);
check('cached run is named on reopen without re-OCRing',
  cached.matchedSender === 'Mail Processing Center' && stubs.driveCreateCalls === callsAfterFirst);

// No name line above the address: the answer stays blank, never a guess.
check('no name line above the address returns blank',
  h.senderNameFromReturnAddress_('PO Box 600\nOaks, PA 19456-0600') === '');
check('postage print above the address returns blank',
  h.senderNameFromReturnAddress_('PRESORTED FIRST-CLASS MAIL\nPO Box 600\nOaks, PA 19456-0600') === '');
check('recipient name above the address is not used as the sender',
  h.senderNameFromReturnAddress_('ALEX MORGAN\nPO Box 600\nOaks, PA 19456-0600') === '');

finish('the sender name falls back to the return address block');
