// The return address is the sender's, never the recipient's: the CVS
// mailer (Dec 26, 2026) showed Jeremy's own address on the opt-out
// card — "352 Valley Brook Rd, Lo Ambler, PA 19002-4343" — because its
// return address is "One CVS Drive" (no leading digit, so the street
// pattern skipped it) and the extractor fell through to the delivery
// address, gluing the "# Lo" printed on the mailer onto "Ambler".
// ("# Lo" is a truncated "Longford" — Jeremy's apartment complex,
// Longford Apartments — printed after his unit number.)
// The extractor now tries every address-shaped anchor in reading order,
// accepts a spelled-out street number, and skips any candidate that is
// the user's own saved address.
// Run with: node tests/test-return-address-not-own.js
const h = require('./harness');
const { check, finish, stubs } = h;

const cvsOcr = [
  'One CVS Drive',
  'Mail Code 1107',
  'Woonsocket, RI 02896-0811',
  'PRSR STD',
  'U.S. Postage PAID',
  'CVS Pharmacy',
  'This is not a bill. It is a marketing message from CVS Pharmacy.',
  'Postmaster, please deliver from 12/28/2026 through 12/31/2026.',
  'D: P105 T4221',
  'Jeremy Peters',
  '352 Valley Brook Rd Apt C4 # Lo Ambler PA 19002-4343',
].join('\n');

// With his address saved, the extractor finds CVS's return address.
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343');
check('CVS mailer returns the sender address, not his own',
  h.extractReturnAddressFromOcrText_(cvsOcr) === 'One CVS Drive, Woonsocket, RI 02896-0811');
check('CVS mailer never shows the "Lo Ambler" misread',
  h.extractReturnAddressFromOcrText_(cvsOcr).indexOf('Lo Ambler') === -1);

// Without a saved address the spelled-out number still finds it.
stubs.userProps.deleteProperty('DU_USER_ADDRESS');
check('CVS mailer returns the sender address with no saved profile',
  h.extractReturnAddressFromOcrText_(cvsOcr) === 'One CVS Drive, Woonsocket, RI 02896-0811');

// When the only address on the scan is his own, the answer is blank,
// not his address back to him.
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343');
check('own-address-only scan returns blank',
  h.extractReturnAddressFromOcrText_('Jeremy Peters\n352 Valley Brook Rd Apt C4 # Lo Ambler PA 19002-4343') === '');

// A P.O. Box return address still wins over the delivery address, even
// when it shares the 5-digit ZIP with his address.
check('P.O. Box return address still preferred over his address',
  h.extractReturnAddressFromOcrText_('PO BOX 119\nAMBLER, PA 19002\nJeremy Peters\n352 Valley Brook Rd Apt C4 Ambler PA 19002-4343') === 'PO BOX 119, AMBLER, PA 19002');

// A normal digit-led return address is unchanged.
check('digit-led return address unchanged',
  h.extractReturnAddressFromOcrText_('123 Main St\nSpringfield, IL 62701\nJeremy Peters\n352 Valley Brook Rd Apt C4 Ambler PA 19002-4343') === '123 Main St, Springfield, IL 62701');

// The fallback still covers a street address without a recognized suffix.
check('fallback covers a suffix-less street address',
  h.extractReturnAddressFromOcrText_('123 Main Plaza\nSpringfield, IL 62701') === '123 Main Plaza Springfield, IL 62701');

finish('the return address is never the recipient’s own');
