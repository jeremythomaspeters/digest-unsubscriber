// Opt-out email address block, USPS Publication 28 style: name on
// the first line, street address (with the secondary unit, if any)
// on the second, city/state/ZIP on the third — all uppercase, the
// street suffix in its standard abbreviation (Road -> RD), the unit
// designator in its standard abbreviation (Apartment -> APT), no
// commas, no periods. Run: node tests/test-optout-address-format.js
const h = require('./harness.js');
const assert = require('node:assert');
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL:', name, '-', e.message); }
}

check('full address with apartment, comma form, is three lines', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4, Springfield, IL 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
});

check('address without an apartment is three lines', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St, Springfield, IL 62701'),
    'ALEX MORGAN\n123 MAIN ST\nSPRINGFIELD IL 62701');
});

check('apartment as its own comma part joins the street line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St, APT 4, Springfield, IL 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
});

check('newline-separated address formats the same way', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4\nSpringfield, IL 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4\nSpringfield\nIL 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
});

check('state and ZIP as separate comma parts join into one city line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4, Springfield, IL, 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St, APT 4, Springfield, IL, 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4\nSpringfield\nIL\n62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4, Springfield, IL, 62701-1234'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701-1234');
});

check('ZIP+4 stays on the city line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St APT 4, Springfield, IL 62701-1234'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701-1234');
});

check('single-part address with no separators is left on one line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Alex Morgan', '123 Main St'),
    'ALEX MORGAN\n123 MAIN ST');
});

check('empty address is just the name', () => {
  assert.strictEqual(h.formatMailingAddress_('Alex Morgan', ''), 'ALEX MORGAN');
  assert.strictEqual(h.formatMailingAddress_('Alex Morgan', '   '), 'ALEX MORGAN');
});

check('the opt-out email body shows the standard block, sign-off stays mixed case', () => {
  const body = h.buildOptOutEmailBody_('Acme Corp', 'Alex Morgan', '123 Main St APT 4, Springfield, IL 62701');
  assert.ok(body.indexOf('Name and address to suppress:\nALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701\n') !== -1);
  assert.ok(body.indexOf('Thank you,\nAlex Morgan') !== -1);
});

// The Mailing Address card shows the same standard form, so the city
// lands on the third line however the address was saved — no hand-edit
// of the stored address needed.
function addressCardTextFor(storedAddress) {
  h.stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
  h.stubs.userProps.setProperty('DU_USER_ADDRESS', storedAddress);
  const card = h.buildMailingAddressCard_();
  h.stubs.userProps.deleteProperty('DU_USER_NAME');
  h.stubs.userProps.deleteProperty('DU_USER_ADDRESS');
  const w = h.allWidgets(card).find((x) => x.topLabel && x.topLabel.indexOf('Saved Mailing Info') === 0);
  assert.ok(w, 'Saved Mailing Info widget present');
  return w.text;
}

check('mailing address card shows the city on the third line for the comma form', () => {
  assert.strictEqual(
    addressCardTextFor('123 Main St APT 4, Springfield, IL, 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
});

check('mailing address card shows the city on the third line for the hand-edited newline form', () => {
  assert.strictEqual(
    addressCardTextFor('123 Main St APT 4\nSpringfield, IL 62701'),
    'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701');
});

console.log('opt-out address format: ' + passed + '/11 checks passed');
