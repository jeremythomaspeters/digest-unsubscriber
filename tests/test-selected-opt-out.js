// "Opt out from selected": checkboxes on the digest card let the user
// opt out from more than one sender but not all — the middle ground
// between the per-piece Opt out button and "Opt out from all".
// Individual Opt out buttons and "Opt out from all" stay exactly as
// they are. Drafts only — nothing is ever sent.
// Run with: node tests/test-selected-opt-out.js
const h = require('./harness');
const { check, finish, allWidgets, allText, findButton } = h;
const { stubs } = h;

const SUBJECT = 'Request to Remove Name and Address from Direct Mail List';

function scanAttachment(filename, bytes) {
  return {
    getName: () => filename,
    getBytes: () => bytes,
    getContentType: () => 'image/jpeg',
    copyBlob: () => ({}),
  };
}

const SCAN_A = '940011223344-066.jpg'; // First National Bank (digest-named)
const SCAN_B = '778899001122-058.jpg'; // unnamed scan (OCR-named Acme)
const SCAN_C = '112233445566-060.jpg'; // Community Ambulance (digest-named, web-form-only)

// The sample digest plus a third real scan: a digest-named piece whose
// lookup finds an opt-out page but no email, so it never drafts.
const threeScanHtml = h.getSampleDigestHtml_().replace(
  '<!-- END MAIL SECTION -->',
  '<table class="mailpiece">\n' +
  '  <tr><td>\n' +
  '    <p>FROM: <span id="campaign-from-span-id">Community Ambulance Association of Ambler</span></p>\n' +
  '    <img src="cid:112233445566-060.jpg" alt="Ambulance Envelope">\n' +
  '    <span class="return-address">P.O. Box 119, Ambler, PA 19002</span>\n' +
  '  </td></tr>\n' +
  '</table>\n' +
  '<!-- END MAIL SECTION -->'
);

stubs.fakeMessage = {
  getBody: () => threeScanHtml,
  getRawContent: () => '',
  getAttachments: () => [
    scanAttachment(SCAN_A, [1, 2, 3]),
    scanAttachment(SCAN_B, [4, 5, 6]),
    scanAttachment(SCAN_C, [7, 8, 9]),
  ],
};

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// The unnamed scan's sender comes from its OCR text; the lookup reply
// depends on the sender, so both stubs route on the prompt text.
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('ACME HEALTH') !== -1) return { companyName: 'Acme Health Group' };
  return null;
};
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('First National Bank') !== -1) {
    return { email: 'privacy@firstnational.example', sourceUrl: 'https://firstnational.example/contact', optOutPageUrl: 'https://firstnational.example/opt-out' };
  }
  if (prompt.indexOf('Acme Health Group') !== -1) {
    return { email: 'privacy@acmehealth.example', sourceUrl: 'https://acmehealth.example/contact', optOutPageUrl: 'https://acmehealth.example/opt-out' };
  }
  if (prompt.indexOf('Community Ambulance Association of Ambler') !== -1) {
    // Opt-out page, no email: web-form-only.
    return { email: null, sourceUrl: null, optOutPageUrl: 'https://amblerambulance.example/opt-out' };
  }
  // Anything else: nothing published.
  return null;
};

function sectionIndexOfWidget(card, pred) {
  for (let i = 0; i < (card.sections || []).length; i++) {
    if ((card.sections[i].widgets || []).some(pred)) return i;
  }
  return -1;
}
function sectionIndexOfButton(card, fnName) {
  return sectionIndexOfWidget(card, (w) =>
    (w.buttons || []).some((b) => b.onClickAction && b.onClickAction.functionName === fnName) ||
    (w.onClickAction && w.onClickAction.functionName === fnName));
}

// --- The selection section on the digest card ---
const digest = h.testParseDigestHtml(threeScanHtml);
const card = h.buildDigestCard_(digest, { messageId: 'sel-msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const selection = allWidgets(card).find((w) => w.kind === 'selectionInput');
check('selection section appears with 2+ scans',
  !!selection);
check('selection input is a checkbox group named selectedScans',
  !!selection && selection.fieldName === 'selectedScans' && selection.type === 'CHECK_BOX');
check('one checkbox item per scannable piece, values are the scan filenames',
  !!selection && selection.items.length === 3 &&
  selection.items.map((i) => i.value).join(',') === [SCAN_A, SCAN_B, SCAN_C].join(','));
check('checkbox labels are sender names, position for the unnamed piece',
  !!selection &&
  selection.items[0].text === 'First National Bank' &&
  selection.items[1].text === 'Unnamed scan 2' &&
  selection.items[2].text === 'Community Ambulance Association of Ambler');
check('selection section sits between the mailpieces and Opt out from all',
  sectionIndexOfWidget(card, (w) => w.kind === 'selectionInput') === 1 &&
  sectionIndexOfButton(card, 'handleBulkOptOutClick') === 2);
const selectedButton = findButton(card, 'handleSelectedOptOutClick');
check('Opt out from selected button is in the selection section',
  !!selectedButton && selectedButton.text === 'Opt out from selected' &&
  sectionIndexOfButton(card, 'handleSelectedOptOutClick') === 1);
check('Opt out from selected button carries only the message id',
  !!selectedButton && selectedButton.onClickAction.parameters.messageId === 'sel-msg-1');
check('Opt out from all button is still there',
  !!findButton(card, 'handleBulkOptOutClick'));
const optOutButtons = allWidgets(card).filter((w) => w.kind === 'textButton' &&
  w.onClickAction && w.onClickAction.functionName === 'handleOptOutClick');
check('individual Opt out buttons are untouched (one per visible piece)',
  optOutButtons.length === 5);

// One scan: no selection section, but the bulk button stays.
const oneScan = {
  counts: { mailpieces: 1 },
  mailpieces: [
    { senderName: 'First National Bank', isRealScan: true, hasExplicitSender: true, returnAddress: 'P.O. Box 1500, Wilmington, DE 19899', scanFilename: SCAN_A },
  ],
};
const oneCard = h.buildDigestCard_(oneScan, { messageId: 'sel-one', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('one scan has no selection section',
  !allWidgets(oneCard).some((w) => w.kind === 'selectionInput') &&
  !findButton(oneCard, 'handleSelectedOptOutClick'));
check('one scan still has Opt out from all',
  !!findButton(oneCard, 'handleBulkOptOutClick'));

// An ads-only digest has no real scan, so no selection and no bulk button.
const adsOnly = {
  counts: { mailpieces: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'USPS Postal Store', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
};
const adsCard = h.buildDigestCard_(adsOnly, { messageId: 'sel-ads', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('ads-only digest has no selection section and no Opt out from selected',
  !allWidgets(adsCard).some((w) => w.kind === 'selectionInput') &&
  !findButton(adsCard, 'handleSelectedOptOutClick'));

// --- Selecting 2 of 3: exactly those 2 drafts, only those 2 listed ---
stubs.ocrText = 'ACME HEALTH GROUP\n100 Main Plaza\nRivertown, OH 43001\nPresorted First-Class Mail';
stubs.createdDrafts.length = 0;
const sel2Card = h.handleSelectedOptOutClick({
  parameters: { messageId: 'sel-msg-2' },
  formInput: { selectedScans: [SCAN_A, SCAN_B] },
}).navigation.pushed;
check('selecting 2 of 3 creates exactly those 2 drafts',
  stubs.createdDrafts.length === 2 &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@firstnational.example') &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@acmehealth.example'));
const fnbDraft = stubs.createdDrafts.find((d) => d.recipient === 'privacy@firstnational.example');
const acmeDraft = stubs.createdDrafts.find((d) => d.recipient === 'privacy@acmehealth.example');
check('selected drafts use the opt-out subject and individual-flow bodies',
  !!fnbDraft && fnbDraft.subject === SUBJECT &&
  fnbDraft.body === h.buildOptOutEmailBody_('First National Bank', 'Alex Morgan', '123 Main St APT 4, Springfield, IL 62701') &&
  !!acmeDraft && acmeDraft.subject === SUBJECT &&
  acmeDraft.body === h.buildOptOutEmailBody_('Acme Health Group', 'Alex Morgan', '123 Main St APT 4, Springfield, IL 62701'));
const sel2Text = allText(sel2Card);
check('results card lists only the selected pieces',
  sel2Text.indexOf('First National Bank') !== -1 &&
  sel2Text.indexOf('Acme Health Group') !== -1 &&
  sel2Text.indexOf('Community Ambulance') === -1);
check('results card title says Opt out from selected',
  !!sel2Card && sel2Card.header.title === 'Opt out from selected');
check('selected results say nothing was sent',
  sel2Text.indexOf('Drafts are in your Gmail Drafts — nothing was sent.') !== -1);

// --- A single string selection is one piece, not an error ---
stubs.createdDrafts.length = 0;
h.handleSelectedOptOutClick({
  parameters: { messageId: 'sel-msg-3' },
  formInput: { selectedScans: SCAN_A },
});
check('a single string selection drafts that one piece',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@firstnational.example');

// --- Selecting a web-form-only piece drafts nothing, lists it as such ---
stubs.createdDrafts.length = 0;
const pageOnlyCard = h.handleSelectedOptOutClick({
  parameters: { messageId: 'sel-msg-4' },
  formInput: { selectedScans: [SCAN_C] },
}).navigation.pushed;
check('selecting a web-form-only piece creates no draft',
  stubs.createdDrafts.length === 0);
check('web-form-only piece is listed as such',
  allText(pageOnlyCard).indexOf('Community Ambulance Association of Ambler') !== -1 &&
  allText(pageOnlyCard).indexOf('Web form only') !== -1);

// --- Selecting none: notification, no drafts ---
stubs.createdDrafts.length = 0;
const noneResponse = h.handleSelectedOptOutClick({
  parameters: { messageId: 'sel-msg-5' },
  formInput: { selectedScans: [] },
});
check('selecting none creates no drafts and returns the select-first notification',
  stubs.createdDrafts.length === 0 &&
  !!noneResponse.notification && noneResponse.notification.text === 'Select at least one mailpiece first.');
const missingResponse = h.handleSelectedOptOutClick({ parameters: { messageId: 'sel-msg-5' } });
check('a missing selection also returns the select-first notification',
  stubs.createdDrafts.length === 0 &&
  !!missingResponse.notification && missingResponse.notification.text === 'Select at least one mailpiece first.');

// --- Time budget: a zero budget with a selection starts nothing ---
const profile = { name: 'Alex Morgan', address: '123 Main St APT 4, Springfield, IL 62701' };
stubs.createdDrafts.length = 0;
const timedOut = h.runBulkOptOut_('sel-msg-6', profile, 0, [SCAN_A, SCAN_B]);
check('a zero budget with a selection starts nothing',
  timedOut.results.length === 2 && timedOut.draftsCreated === 0 && timedOut.pending === 2);
check('a zero budget with a selection records nothing processed',
  stubs.createdDrafts.length === 0 && stubs.userCache.get('DU_BULK_sel-msg-6') === null);
const pendingCard = h.buildBulkOptOutResultCard_(timedOut, 'sel-msg-6', [SCAN_A, SCAN_B]);
const continueBtn = findButton(pendingCard, 'handleBulkOptOutClick');
check('Continue on a selected run carries the selection',
  !!continueBtn && continueBtn.text === 'Continue' &&
  continueBtn.onClickAction.parameters.messageId === 'sel-msg-6' &&
  continueBtn.onClickAction.parameters.selectedFilenames === [SCAN_A, SCAN_B].join(','));
check('selected pending card title says Opt out from selected',
  pendingCard.header.title === 'Opt out from selected');

// Continue with the selection creates only the selected drafts.
stubs.createdDrafts.length = 0;
const continuedCard = h.handleBulkOptOutClick({
  parameters: { messageId: 'sel-msg-6', selectedFilenames: [SCAN_A, SCAN_B].join(',') },
}).navigation.pushed;
check('Continue with the selection creates only the selected drafts',
  stubs.createdDrafts.length === 2 &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@firstnational.example') &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@acmehealth.example'));
check('Continue with the selection lists only the selected pieces',
  allText(continuedCard).indexOf('First National Bank') !== -1 &&
  allText(continuedCard).indexOf('Acme Health Group') !== -1 &&
  allText(continuedCard).indexOf('Community Ambulance') === -1);
check('Continue with the selection has no Continue button left',
  !findButton(continuedCard, 'handleBulkOptOutClick'));

// A repeat tap with the same selection creates no duplicate drafts.
stubs.createdDrafts.length = 0;
const repeatCard = h.handleSelectedOptOutClick({
  parameters: { messageId: 'sel-msg-6' },
  formInput: { selectedScans: [SCAN_A, SCAN_B] },
}).navigation.pushed;
check('a repeat tap creates no duplicate drafts for selected pieces',
  stubs.createdDrafts.length === 0);
check('a repeat tap still lists both selected pieces as draft created',
  (allText(repeatCard).match(/Draft created/g) || []).length === 2);

// --- Regression: "Opt out from all" still processes all pieces ---
stubs.createdDrafts.length = 0;
const allCard = h.handleBulkOptOutClick({ parameters: { messageId: 'sel-msg-7' } }).navigation.pushed;
check('"Opt out from all" still creates a draft per piece with a found email',
  stubs.createdDrafts.length === 2 &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@firstnational.example') &&
  stubs.createdDrafts.some((d) => d.recipient === 'privacy@acmehealth.example'));
check('"Opt out from all" still lists every piece, including the web-form-only one',
  allText(allCard).indexOf('First National Bank') !== -1 &&
  allText(allCard).indexOf('Acme Health Group') !== -1 &&
  allText(allCard).indexOf('Community Ambulance Association of Ambler') !== -1);
check('"Opt out from all" results card keeps its title',
  !!allCard && allCard.header.title === 'Opt out from all');

// --- Normalization helpers ---
check('normalizeSelectedScans_ handles arrays, strings, and missing values',
  JSON.stringify(h.normalizeSelectedScans_(['a.jpg', 'b.jpg'])) === JSON.stringify(['a.jpg', 'b.jpg']) &&
  JSON.stringify(h.normalizeSelectedScans_('a.jpg')) === JSON.stringify(['a.jpg']) &&
  JSON.stringify(h.normalizeSelectedScans_(undefined)) === JSON.stringify([]) &&
  JSON.stringify(h.normalizeSelectedScans_('')) === JSON.stringify([]));
check('parseSelectedFilenamesParam_ handles joined, empty, and missing values',
  JSON.stringify(h.parseSelectedFilenamesParam_('a.jpg,b.jpg')) === JSON.stringify(['a.jpg', 'b.jpg']) &&
  h.parseSelectedFilenamesParam_('') === null &&
  h.parseSelectedFilenamesParam_(undefined) === null);

finish('opt out from selected');
