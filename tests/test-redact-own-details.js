// Gemini only runs once the key, name, and address are all saved, and
// the saved name and address are removed from envelope text before it
// is sent. The fictional saved identity is Alex Taylor Morgan at
// 123 Main St APT 4, Springfield, IL 62701 — no real details appear
// in this file, including in the strip checks below.
// Run with: node tests/test-redact-own-details.js
const h = require('./harness');
const { check, finish, stubs, allText, findButton } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// --- stripping: the name, in its OCR forms ---
check('full name is removed, case-insensitively',
  h.redactOwnDetailsFromOcrText_('ACME\nALEX TAYLOR MORGAN\nPO Box 1') === 'ACME PO Box 1');
check('name without the middle name is removed',
  h.redactOwnDetailsFromOcrText_('Alex Morgan\nPO Box 1') === 'PO Box 1');
check('name with a middle initial is removed',
  h.redactOwnDetailsFromOcrText_('ALEX T. MORGAN\nPO Box 1') === 'PO Box 1' &&
  h.redactOwnDetailsFromOcrText_('Alex T Morgan\nPO Box 1') === 'PO Box 1');
check('a first name alone is not removed',
  h.redactOwnDetailsFromOcrText_('Hello Alex, welcome to Acme') === 'Hello Alex, welcome to Acme');
check('a different name is not removed',
  h.redactOwnDetailsFromOcrText_('JORDAN LEE SMITH\nPO Box 9') === 'JORDAN LEE SMITH\nPO Box 9');

// --- stripping: the address, in its OCR forms ---
check('full address is removed across lines and commas',
  h.redactOwnDetailsFromOcrText_('ACME\nAlex Taylor Morgan\n123 Main St Apt 4, Springfield, IL 62701') === 'ACME' &&
  h.redactOwnDetailsFromOcrText_('ACME\nALEX TAYLOR MORGAN\n123 MAIN ST APT 4 SPRINGFIELD IL 62701') === 'ACME');
check('spelled-out suffix is removed like the abbreviation',
  h.redactOwnDetailsFromOcrText_('123 Main Street Apt. 4, Springfield, IL 62701') === '' &&
  h.redactOwnDetailsFromOcrText_('123 MAIN ST APT 4 SPRINGFIELD IL 62701') === '');
check('unit designator variants are removed',
  h.redactOwnDetailsFromOcrText_('123 Main St # 4, Springfield, IL 62701') === '' &&
  h.redactOwnDetailsFromOcrText_('123 Main St Apt. 4, Springfield, IL 62701') === '' &&
  h.redactOwnDetailsFromOcrText_('123 Main St 4, Springfield, IL 62701') === '');
check('street part alone is removed without the city',
  h.redactOwnDetailsFromOcrText_('ACME\n123 Main St Apt 4\nSpringfield') === 'ACME Springfield');
check('truncated remnant after the street goes with the address',
  h.redactOwnDetailsFromOcrText_('123 Main St Apt 4 # Ga Springfield, IL 62701') === '');
check('city, state, and ZIP alone are not removed',
  h.redactOwnDetailsFromOcrText_('Meet us in Springfield, IL 62701') === 'Meet us in Springfield, IL 62701');
check('a different unit at the same street number is not removed',
  h.redactOwnDetailsFromOcrText_('123 Main St APT 9, Springfield, IL 62701') === '123 Main St APT 9, Springfield, IL 62701');
check('a different street number is not removed',
  h.redactOwnDetailsFromOcrText_('124 Main St Apt 4, Springfield, IL 62701') === '124 Main St Apt 4, Springfield, IL 62701');
check('a sender return address in the same text is left alone',
  h.redactOwnDetailsFromOcrText_('ACME\nPO Box 6508, Carol Stream, IL 60197\nAlex Taylor Morgan\n123 Main St Apt 4, Springfield, IL 62701') ===
  'ACME PO Box 6508, Carol Stream, IL 60197');
check('nothing saved means nothing is removed',
  (function () {
    stubs.userProps.deleteProperty('DU_USER_NAME');
    stubs.userProps.deleteProperty('DU_USER_ADDRESS');
    const out = h.redactOwnDetailsFromOcrText_('Alex Taylor Morgan\n123 Main St Apt 4');
    stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
    stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
    return out === 'Alex Taylor Morgan\n123 Main St Apt 4';
  })());

// --- the gate: every Gemini call needs key + name + address ---
stubs.identifyReply = { companyName: 'Acme' };
check('identify does not call Gemini without a saved name and address',
  (function () {
    stubs.userProps.deleteProperty('DU_USER_NAME');
    stubs.userProps.deleteProperty('DU_USER_ADDRESS');
    const before = stubs.urlFetchOptions.length;
    const out = h.identifyOcrSender_('ACME\nAlex Taylor Morgan\n123 Main St Apt 4');
    stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
    stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
    return out === '' && stubs.urlFetchOptions.length === before;
  })());
check('identify with all three saved sends no name or address to Gemini',
  (function () {
    const before = stubs.urlFetchOptions.length;
    const out = h.identifyOcrSender_('ACME\nAlex Taylor Morgan\n123 Main St Apt 4, Springfield, IL 62701');
    const sent = JSON.parse(stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1].payload).contents[0].parts[0].text;
    return out === 'Acme' && stubs.urlFetchOptions.length === before + 1 &&
      sent.indexOf('Alex') === -1 && sent.indexOf('123 Main') === -1 &&
      sent.indexOf('62701') === -1 && sent.indexOf('Springfield') === -1;
  })());

// --- the lookup gate ---
stubs.geminiReply = { email: 'contact@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
check('lookup without a saved name and address reports no_profile and calls nothing',
  (function () {
    stubs.userProps.deleteProperty('DU_USER_NAME');
    stubs.userProps.deleteProperty('DU_USER_ADDRESS');
    const before = stubs.urlFetchOptions.length;
    const r = h.lookupCompanyEmail_('Acme', 'PO Box 1, Rivertown, OH 43001');
    stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
    stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
    return r.status === 'no_profile' && stubs.urlFetchOptions.length === before;
  })());
check('lookup with all three saved proceeds',
  h.lookupCompanyEmail_('Acme', 'PO Box 1, Rivertown, OH 43001').status === 'found');
check('a saved lookup is still returned without a saved name and address',
  (function () {
    stubs.userProps.deleteProperty('DU_USER_NAME');
    stubs.userProps.deleteProperty('DU_USER_ADDRESS');
    const r = h.lookupCompanyEmail_('Acme', 'PO Box 1, Rivertown, OH 43001');
    stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
    stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
    return r.status === 'found' && r.cached === true;
  })());

// --- the no_profile card and the Email Lookup disclosure ---
check('no_profile opt-out card points at the Mailing Address card',
  (function () {
    // A fresh sender name: 'Acme' already has a saved lookup, and a
    // saved lookup is returned without calling Gemini — so it would
    // show 'found' instead of 'no_profile'.
    stubs.userProps.deleteProperty('DU_USER_NAME');
    stubs.userProps.deleteProperty('DU_USER_ADDRESS');
    const card = h.buildSenderOptOutCard_({
      senderName: 'Beta Corp', hasExplicitSender: 'true', senderFromOcr: 'false',
      returnAddress: 'PO Box 2, Rivertown, OH 43001', isJunk: 'false',
      isCurrentResident: 'false', mailClass: '', isRealScan: 'false',
      messageId: '', scanFilename: '', ocrError: ''
    });
    stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
    stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
    return allText(card).indexOf('needs your name and mailing address saved first') !== -1 &&
      allText(card).indexOf('Open Mailing Address') !== -1 &&
      !!findButton(card, 'handleOpenMailingAddressCard');
  })());
check('Email Lookup card says opening a digest sends envelope text to Gemini',
  allText(h.buildLookupCard_()).indexOf('may include other names on the mail') !== -1 &&
  allText(h.buildLookupCard_()).indexOf('your saved name and address are removed from that text first') !== -1);

finish('Gemini runs only with key, name, and address saved, and envelope text is stripped first');
