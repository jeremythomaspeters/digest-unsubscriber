// OCR accuracy improvements: common PO Box OCR variants, ZIP lookalikes,
// street suffixes, and Gemini output guards.
const h = require('./harness');
const { check, finish, stubs } = h;

check('P.O. Box remains accurate',
  h.extractReturnAddressFromOcrText_('ACME\nP.O. Box 85149\nRichmond, VA 23295-0001') ===
  'P.O. Box 85149, Richmond, VA 23295-0001');

check('Post Office Box OCR variant is found',
  h.extractReturnAddressFromOcrText_('ACME\nPost Office Box 600\nOaks, PA 19456-0600') ===
  'Post Office Box 600, Oaks, PA 19456-0600');

check('P0 lookalike and ZIP lookalikes are normalized',
  h.extractReturnAddressFromOcrText_('ACME\nP0 Box 85149\nRichmond, VA 2329S') ===
  'PO Box 85149, Richmond, VA 23295');

check('additional street suffix is recognized',
  h.extractReturnAddressFromOcrText_('ACME\n100 Main Parkway\nAlbany, NY 12207') ===
  '100 Main Parkway, Albany, NY 12207');

check('sender fallback accepts Post Office Box variants',
  h.senderNameFromReturnAddress_('ACME HOLDINGS\nPost Office Box 600\nOaks, PA 19456') ===
  'Acme Holdings');

check('sender fallback accepts P0 Box OCR variants',
  h.senderNameFromReturnAddress_('BLUE SKY FUND\nP0 Box 600\nOaks, PA 19456') ===
  'Blue Sky Fund');

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.identifyReply = { companyName: 'United States Postage Paid' };
check('postage print is rejected as a Gemini sender name',
  h.identifyOcrSender_('United States Postage Paid\nPO Box 600\nOaks, PA 19456') === '');

stubs.identifyReply = { companyName: 'That Means More Massive Facilities in Our Towns, More Strain on Our Electric Grid' };
check('headline sentences are rejected as Gemini sender names',
  h.identifyOcrSender_('That Means More Massive Facilities\nPO Box 600\nOaks, PA 19456') === '');

finish('OCR accuracy improvements');
