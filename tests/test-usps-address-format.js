// USPS Publication 28 postal addressing standards for the mailing
// address: Appendix C1 street suffix abbreviations, Appendix C2
// secondary unit designators, 213 (the unit goes at the end of the
// Delivery Address Line) and 213.3 (when it cannot fit there, on
// the line immediately above it), and 212 (uppercase letters
// preferred on all lines of the address block).
// Run with: node tests/test-usps-address-format.js
const h = require('./harness');
const { check, finish, stubs } = h;

// --- Appendix C1: street suffixes ---

check('Road becomes RD, Street ST, Avenue AVE, Boulevard BLVD',
  h.standardizeStreetLine_('123 Valley Brook Road') === '123 VALLEY BROOK RD'
  && h.standardizeStreetLine_('123 Main Street') === '123 MAIN ST'
  && h.standardizeStreetLine_('123 Main Avenue') === '123 MAIN AVE'
  && h.standardizeStreetLine_('123 Main Boulevard') === '123 MAIN BLVD'
  && h.standardizeStreetLine_('123 Main Drive') === '123 MAIN DR'
  && h.standardizeStreetLine_('123 Main Lane') === '123 MAIN LN'
  && h.standardizeStreetLine_('123 Main Court') === '123 MAIN CT'
  && h.standardizeStreetLine_('123 Main Street') === '123 MAIN ST');
check('only the last word is a suffix — Valley stays VALLEY',
  h.standardizeStreetLine_('352 Valley Brook Rd') === '352 VALLEY BROOK RD'
  && h.standardizeStreetLine_('123 Valley Brook') === '123 VALLEY BRK');
check('a street with no suffix and a P.O. Box stay readable',
  h.standardizeStreetLine_('123 Main') === '123 MAIN'
  && h.standardizeStreetLine_('P.O. Box 600') === 'PO BOX 600');
check('common variant spellings standardize too',
  h.standardizeStreetLine_('123 Main Strt') === '123 MAIN ST'
  && h.standardizeStreetLine_('123 Main Boul') === '123 MAIN BLVD');

// --- Appendix C2: secondary unit designators ---

check('long-form designators become their abbreviations',
  h.standardizeSecondaryUnit_('Apartment C4') === 'APT C4'
  && h.standardizeSecondaryUnit_('Suite 200') === 'STE 200'
  && h.standardizeSecondaryUnit_('Unit 5') === 'UNIT 5'
  && h.standardizeSecondaryUnit_('Room 12') === 'RM 12'
  && h.standardizeSecondaryUnit_('Department 3') === 'DEPT 3'
  && h.standardizeSecondaryUnit_('Floor 2') === 'FL 2'
  && h.standardizeSecondaryUnit_('Building A') === 'BLDG A'
  && h.standardizeSecondaryUnit_('Lot 7') === 'LOT 7'
  && h.standardizeSecondaryUnit_('Trailer 9') === 'TRLR 9');
check('designators that need no range stay on their own',
  h.standardizeSecondaryUnit_('FRNT') === 'FRNT'
  && h.standardizeSecondaryUnit_('REAR') === 'REAR'
  && h.standardizeSecondaryUnit_('SIDE') === 'SIDE'
  && h.standardizeSecondaryUnit_('UPPR') === 'UPPR');
check('a pound sign becomes APT when the designation is known',
  h.standardizeSecondaryUnit_('# 4') === 'APT 4');
check('a bare number in the box is an apartment',
  h.standardizeSecondaryUnit_('C4') === 'APT C4'
  && h.standardizeSecondaryUnit_('200') === 'APT 200');
check('an empty unit stays empty',
  h.standardizeSecondaryUnit_('') === ''
  && h.standardizeSecondaryUnit_('   ') === '');

// --- 213 / 213.3: where the unit goes ---

check('the unit goes at the end of the delivery line when it fits',
  h.formatMailingAddress_('Jeremy Thomas Peters', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343')
  === 'JEREMY THOMAS PETERS\n352 VALLEY BROOK RD APT C4\nAMBLER PA 19002-4343');
check('the unit goes on the line above when the delivery line runs long',
  h.formatMailingAddress_('Alex Morgan', '1234 Martin Luther King Junior Boulevard APT 1234, Springfield, IL 62701')
  === 'ALEX MORGAN\nAPT 1234\n1234 MARTIN LUTHER KING JUNIOR BLVD\nSPRINGFIELD IL 62701');
check('a long street with no unit stays on one delivery line',
  h.formatMailingAddress_('Alex Morgan', '1234 Martin Luther King Junior Boulevard, Springfield, IL 62701')
  === 'ALEX MORGAN\n1234 MARTIN LUTHER KING JUNIOR BLVD\nSPRINGFIELD IL 62701');

// --- The full standardized block ---

check('a typed-out address standardizes end to end',
  h.formatMailingAddress_('Alex Morgan', '123 Main Street Apartment 4, Springfield, IL 62701')
  === 'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
check('a suite address standardizes end to end',
  h.formatMailingAddress_('Alex Morgan', '500 Business Parkway Suite 200, Springfield, IL 62701')
  === 'ALEX MORGAN\n500 BUSINESS PKWY STE 200\nSPRINGFIELD IL 62701');

// --- Split and join keep the designator with the number ---

check('split keeps the designator with the number',
  JSON.stringify(h.splitMailingAddress_('352 Valley Brook Rd APT C4, Ambler, PA 19002-4343'))
  === JSON.stringify({ street: '352 Valley Brook Rd', apartment: 'APT C4', city: 'Ambler', state: 'PA', zip: '19002-4343' })
  && JSON.stringify(h.splitMailingAddress_('500 Business Pkwy STE 200, Springfield, IL 62701'))
  === JSON.stringify({ street: '500 Business Pkwy', apartment: 'STE 200', city: 'Springfield', state: 'IL', zip: '62701' })
  && JSON.stringify(h.splitMailingAddress_('123 Main St # 4, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: '# 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('a street named Apartment is a street, not a unit',
  JSON.stringify(h.splitMailingAddress_('123 Apartment Rd, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Apartment Rd', apartment: '', city: 'Springfield', state: 'IL', zip: '62701' }));
check('join standardizes the designator it stores',
  h.joinMailingAddress_('352 Valley Brook Rd', 'Apartment C4', 'Ambler', 'PA', '19002-4343')
  === '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343'
  && h.joinMailingAddress_('500 Business Pkwy', 'STE 200', 'Springfield', 'IL', '62701')
  === '500 Business Pkwy STE 200, Springfield, IL 62701'
  && h.joinMailingAddress_('123 Main St', '# 4', 'Springfield', 'IL', '62701')
  === '123 Main St APT 4, Springfield, IL 62701');

finish('the mailing address follows USPS Publication 28');
