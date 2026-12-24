// Opt-out email address block: name on the first line, street address
// (with apartment number, if any) on the second, city/state/ZIP on the
// third. Run: node tests/test-optout-address-format.js
const h = require('./harness.js');
const assert = require('node:assert');
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL:', name, '-', e.message); }
}

check('full address with apartment, comma form, is three lines', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4, Ambler, PA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
});

check('address without an apartment is three lines', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd, Ambler, PA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd\nAmbler, PA 19002');
});

check('apartment as its own comma part stays on the street line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd, APT C4, Ambler, PA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd, APT C4\nAmbler, PA 19002');
});

check('newline-separated address formats the same way', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4\nAmbler, PA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4\nAmbler\nPA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
});

check('state and ZIP as separate comma parts join into one city line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4, Ambler, PA, 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd, APT C4, Ambler, PA, 19002'),
    'Jeremy Peters\n352 Valley Brook Rd, APT C4\nAmbler, PA 19002');
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4\nAmbler\nPA\n19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4, Ambler, PA, 19002-4343'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002-4343');
});

check('ZIP+4 stays on the city line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '352 Valley Brook Rd APT C4, Ambler, PA 19002-4343'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002-4343');
});

check('single-part address with no separators is left on one line', () => {
  assert.strictEqual(
    h.formatMailingAddress_('Jeremy Peters', '123 Main St'),
    'Jeremy Peters\n123 Main St');
});

check('empty address is just the name', () => {
  assert.strictEqual(h.formatMailingAddress_('Jeremy Peters', ''), 'Jeremy Peters');
  assert.strictEqual(h.formatMailingAddress_('Jeremy Peters', '   '), 'Jeremy Peters');
});

check('the opt-out email body shows the three-line block', () => {
  const body = h.buildOptOutEmailBody_('Acme Corp', 'Jeremy Peters', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
  assert.ok(body.indexOf('Name and address to suppress:\nJeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002\n') !== -1);
  assert.ok(body.indexOf('Thank you,\nJeremy Peters') !== -1);
});

// The digest card footer shows the same three-line form, so the city
// lands on the third line however the address was saved — no hand-edit
// of the stored address needed.
function footerTextFor(storedAddress) {
  h.stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
  h.stubs.userProps.setProperty('DU_USER_ADDRESS', storedAddress);
  const card = h.buildDigestCard_(
    { counts: { mailpieces: 1, packages: 0 },
      mailpieces: [{ senderName: 'AARP', isRealScan: false, hasExplicitSender: true, returnAddress: '' }],
      packages: [] },
    { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
  h.stubs.userProps.deleteProperty('DU_USER_NAME');
  h.stubs.userProps.deleteProperty('DU_USER_ADDRESS');
  const w = h.allWidgets(card).find((x) => x.topLabel && x.topLabel.indexOf('Saved Mailing Info') === 0);
  assert.ok(w, 'Saved Mailing Info widget present');
  return w.text;
}

check('digest footer shows the city on the third line for the comma form', () => {
  assert.strictEqual(
    footerTextFor('352 Valley Brook Rd APT C4, Ambler, PA, 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
});

check('digest footer shows the city on the third line for the hand-edited newline form', () => {
  assert.strictEqual(
    footerTextFor('352 Valley Brook Rd APT C4\nAmbler, PA 19002'),
    'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
});

console.log('opt-out address format: ' + passed + '/11 checks passed');
