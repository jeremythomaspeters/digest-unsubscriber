// "Opt out from all": one tap runs the same OCR + lookup + draft
// pipeline as the per-piece Opt out button over every visible real
// scan, and reports each outcome. Individual Opt out buttons stay
// exactly as they are. Drafts only — nothing is ever sent.
// Run with: node tests/test-bulk-opt-out.js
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
const SCAN_B = '778899001122-058.jpg'; // unnamed scan (OCR-named)

// The sample digest's two real scans; the AARP/Valpak campaign pieces
// have no scan and are never touched by the bulk run.
stubs.fakeMessage = {
  getBody: () => h.getSampleDigestHtml_(),
  getRawContent: () => '',
  getAttachments: () => [
    scanAttachment(SCAN_A, [1, 2, 3]),
    scanAttachment(SCAN_B, [4, 5, 6]),
  ],
};

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// The unnamed scan's sender comes from its OCR text; the lookup reply
// depends on the sender, so both stubs route on the prompt text.
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('ACME HEALTH') !== -1) return { companyName: 'Acme Health Group' };
  if (prompt.indexOf('COMMUNITY AMBULANCE') !== -1) return { companyName: 'Community Ambulance Association of Ambler' };
  if (prompt.indexOf('NO EMAIL') !== -1) return { companyName: 'No Email Company' };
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
  // 'No Email Company' and anything else: nothing published.
  return null;
};

function sectionIndexOfButton(card, fnName) {
  for (let i = 0; i < (card.sections || []).length; i++) {
    for (const w of (card.sections[i].widgets || [])) {
      for (const b of (w.buttons || [])) {
        if (b.onClickAction && b.onClickAction.functionName === fnName) return i;
      }
      if (w.onClickAction && w.onClickAction.functionName === fnName) return i;
    }
  }
  return -1;
}

// --- The button on the digest card ---
const digest = h.testParseDigestHtml(h.getSampleDigestHtml_());
const card = h.buildDigestCard_(digest, { messageId: 'bulk-msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const bulkButton = findButton(card, 'handleBulkOptOutClick');
check('digest card has an Opt out from all button',
  !!bulkButton && bulkButton.text === 'Opt out from all');
check('bulk button carries only the message id',
  !!bulkButton && bulkButton.onClickAction.parameters.messageId === 'bulk-msg-1');
check('bulk button is in its own section',
  sectionIndexOfButton(card, 'handleBulkOptOutClick') !== -1 &&
  card.sections[sectionIndexOfButton(card, 'handleBulkOptOutClick')].widgets.length === 1);
const optOutButtons = allWidgets(card).filter((w) => w.kind === 'textButton' &&
  w.onClickAction && w.onClickAction.functionName === 'handleOptOutClick');
check('individual Opt out buttons are untouched (one per visible piece)',
  optOutButtons.length === 4);

// An ads-only digest has no real scan, so no button.
const adsOnly = {
  counts: { mailpieces: 0 },
  mailpieces: [
    { senderName: 'Advertiser Campaign', isRealScan: false, hasExplicitSender: false, returnAddress: '' },
    { senderName: 'USPS Postal Store', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
};
const adsCard = h.buildDigestCard_(adsOnly, { messageId: 'bulk-ads', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('ads-only digest has no Opt out from all button', !findButton(adsCard, 'handleBulkOptOutClick'));

// --- One tap: one draft per piece with a found email ---
stubs.ocrText = 'ACME HEALTH GROUP\n100 Main Plaza\nRivertown, OH 43001\nPresorted First-Class Mail';
stubs.createdDrafts.length = 0;
const response = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-2' } });
const resultCard = response.navigation.pushed;
check('one tap creates one draft per piece with a found email',
  stubs.createdDrafts.length === 2);
const fnbDraft = stubs.createdDrafts.find((d) => d.recipient === 'privacy@firstnational.example');
const acmeDraft = stubs.createdDrafts.find((d) => d.recipient === 'privacy@acmehealth.example');
check('drafts use the opt-out subject',
  !!fnbDraft && fnbDraft.subject === SUBJECT && !!acmeDraft && acmeDraft.subject === SUBJECT);
check('draft bodies match the individual flow for each sender',
  !!fnbDraft && fnbDraft.body === h.buildOptOutEmailBody_('First National Bank', 'Alex Morgan', '123 Main St APT 4, Springfield, IL 62701') &&
  !!acmeDraft && acmeDraft.body === h.buildOptOutEmailBody_('Acme Health Group', 'Alex Morgan', '123 Main St APT 4, Springfield, IL 62701'));
check('results header counts the drafts created',
  !!resultCard && resultCard.header.subtitle === '2 drafts created');
const resultText = allText(resultCard);
check('results list every piece with its outcome',
  resultText.indexOf('First National Bank') !== -1 &&
  resultText.indexOf('Acme Health Group') !== -1 &&
  (resultText.match(/Draft created/g) || []).length === 2);
check('each drafted row says to check the address first',
  (resultText.match(/check this address first/g) || []).length === 2);
check('results say nothing was sent',
  resultText.indexOf('Drafts are in your Gmail Drafts — nothing was sent.') !== -1);
check('results card has a Back to digest button and no Continue button',
  !!findButton(resultCard, 'handleBulkBackToDigest') && !findButton(resultCard, 'handleBulkOptOutClick'));
const bulkPut = stubs.userCache._puts.find((p) => p.key === 'DU_BULK_bulk-msg-2');
check('processed pieces are remembered for 1 day',
  !!bulkPut && bulkPut.ttl === 86400);

// --- A web-form-only piece gets no draft, its page is listed ---
stubs.ocrText = 'COMMUNITY AMBULANCE ASSOCIATION OF AMBLER\n1414 E Butler Pike\nAmbler, PA 19002\nNon Profit Org';
stubs.createdDrafts.length = 0;
const pageOnlyCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-3' } }).navigation.pushed;
check('web-form-only piece gets no draft (only the found piece does)',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@firstnational.example');
const pageOnlyText = allText(pageOnlyCard);
check('web-form-only piece is listed as such',
  pageOnlyText.indexOf('Community Ambulance Association of Ambler') !== -1 &&
  pageOnlyText.indexOf('Web form only') !== -1);
const pageButton = allWidgets(pageOnlyCard).find((w) => w.kind === 'textButton' &&
  w.openLink && w.openLink.url === 'https://amblerambulance.example/opt-out');
check('web-form-only piece lists its opt-out page as a button', !!pageButton);
check('header counts only the drafts actually created',
  pageOnlyCard.header.subtitle === '1 draft created');

// --- A piece with nothing published gets no draft ---
stubs.ocrText = 'NO EMAIL COMPANY\n9 Nowhere Lane\nRivertown, OH 43001';
stubs.createdDrafts.length = 0;
const notFoundCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-4' } }).navigation.pushed;
check('not-found piece gets no draft',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@firstnational.example');
check('not-found piece is listed as such',
  allText(notFoundCard).indexOf('No Email Company') !== -1 &&
  allText(notFoundCard).indexOf('No email found') !== -1);
check('the note appears once per drafted row, never on a non-drafted row',
  (pageOnlyText.match(/check this address first/g) || []).length ===
    (pageOnlyText.match(/Draft created/g) || []).length &&
  (allText(notFoundCard).match(/check this address first/g) || []).length ===
    (allText(notFoundCard).match(/Draft created/g) || []).length);

// --- A piece with no sender name at all gets no draft ---
stubs.ocrText = 'ALEX MORGAN\n123 MAIN ST APT 4\nSPRINGFIELD IL 62701\nPRESORTED FIRST-CLASS MAIL U.S. POSTAGE PAID';
stubs.createdDrafts.length = 0;
const unidentifiedCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-5' } }).navigation.pushed;
check('unidentified piece gets no draft',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@firstnational.example');
check('unidentified piece is listed with the no-action note',
  allText(unidentifiedCard).indexOf("Couldn't identify the sender — no opt-out action for this piece") !== -1);

// --- No key: the key notice, no drafts, no lookups ---
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.createdDrafts.length = 0;
stubs.geminiCalls = 0;
const noKeyCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-6' } }).navigation.pushed;
check('no key creates no drafts', stubs.createdDrafts.length === 0);
check('no key makes no Gemini call', stubs.geminiCalls === 0);
check('no key shows the add-your-key notice',
  allText(noKeyCard).indexOf('needs your own Gemini API key') !== -1);
check('no key card offers the Email Lookup card',
  !!findButton(noKeyCard, 'handleOpenLookupCard'));
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// --- Incomplete profile: the address notice, no drafts ---
stubs.userProps.deleteProperty('DU_USER_NAME');
stubs.createdDrafts.length = 0;
stubs.geminiCalls = 0;
const noProfileCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-7' } }).navigation.pushed;
check('incomplete profile creates no drafts', stubs.createdDrafts.length === 0);
check('incomplete profile makes no Gemini call', stubs.geminiCalls === 0);
check('incomplete profile shows the mailing-info notice',
  allText(noProfileCard).indexOf('needs your name and mailing address first') !== -1);
check('incomplete profile card opens the Mailing Address card',
  !!findButton(noProfileCard, 'handleOpenMailingAddressCard'));
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');

// --- Time budget: nothing starts, everything waits for Continue ---
stubs.ocrText = 'ACME HEALTH GROUP\n100 Main Plaza\nRivertown, OH 43001\nPresorted First-Class Mail';
stubs.createdDrafts.length = 0;
const profile = { name: 'Alex Morgan', address: '123 Main St APT 4, Springfield, IL 62701' };
const timedOut = h.runBulkOptOut_('bulk-msg-8', profile, 0);
check('a spent time budget starts no pieces',
  timedOut.results.length === 2 && timedOut.draftsCreated === 0 && timedOut.pending === 2);
check('a spent time budget creates no drafts and records nothing processed',
  stubs.createdDrafts.length === 0 && stubs.userCache.get('DU_BULK_bulk-msg-8') === null);
check('timed-out pieces are listed as not yet processed',
  timedOut.results.every((r) => r.status === 'pending'));
const pendingCard = h.buildBulkOptOutResultCard_(timedOut, 'bulk-msg-8');
check('pending results card offers Continue',
  !!findButton(pendingCard, 'handleBulkOptOutClick') &&
  findButton(pendingCard, 'handleBulkOptOutClick').text === 'Continue');
check('pending results card still says nothing was sent',
  allText(pendingCard).indexOf('Drafts are in your Gmail Drafts — nothing was sent.') !== -1);

// Tapping Continue runs the same digest: both pieces draft now.
stubs.createdDrafts.length = 0;
const continuedCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-8' } }).navigation.pushed;
check('Continue creates the waiting drafts',
  stubs.createdDrafts.length === 2);
check('Continue header counts the drafts',
  continuedCard.header.subtitle === '2 drafts created');
check('Continue card has no Continue button left',
  !findButton(continuedCard, 'handleBulkOptOutClick'));

// A third tap on the same digest creates no duplicate drafts.
stubs.createdDrafts.length = 0;
const thirdCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-8' } }).navigation.pushed;
check('a repeat tap creates no duplicate drafts', stubs.createdDrafts.length === 0);
check('a repeat tap still lists both pieces as draft created',
  (allText(thirdCard).match(/Draft created/g) || []).length === 2);

// --- Resume with a seeded cache entry: the processed piece is skipped ---
stubs.userCache.put('DU_BULK_bulk-msg-9', JSON.stringify({
  '940011223344-066.jpg': { status: 'draft', senderName: 'First National Bank', email: 'privacy@firstnational.example', pageUrl: '', message: '' },
}), 86400);
stubs.createdDrafts.length = 0;
const resumedCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-9' } }).navigation.pushed;
check('resume creates only the unprocessed piece\'s draft',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@acmehealth.example');
check('resume header counts drafts from both runs',
  resumedCard.header.subtitle === '2 drafts created');
check('resume lists the seeded piece from its recorded outcome',
  allText(resumedCard).indexOf('First National Bank') !== -1 &&
  (allText(resumedCard).match(/Draft created/g) || []).length === 2);

// --- A lookup error is not recorded as processed: a resume retries it ---
let acmeFails = true;
const baseGeminiReply = stubs.geminiReply;
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Acme Health Group') !== -1 && acmeFails) {
    throw new Error('Gemini API returned HTTP 429');
  }
  return baseGeminiReply(prompt);
};
stubs.ocrText = 'ACME HEALTH GROUP\n100 Main Plaza\nRivertown, OH 43001\nPresorted First-Class Mail';
stubs.createdDrafts.length = 0;
// The earlier sections already cached Acme's found lookup — clear it,
// or the 429 below never fires and both pieces draft.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Acme Health Group', '100 Main Plaza, Rivertown, OH 43001'));
const errorCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-10' } }).navigation.pushed;
check('a 429 fails that piece but the other piece still drafts',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@firstnational.example');
const errorText = allText(errorCard);
check('the errored piece is listed as an error, not as no-email-found',
  errorText.indexOf('Acme Health Group') !== -1 && errorText.indexOf('Error:') !== -1);
const recorded10 = JSON.parse(stubs.userCache.get('DU_BULK_bulk-msg-10') || '{}');
check('the errored piece is not recorded as processed',
  !recorded10['778899001122-058.jpg'] && !!recorded10['940011223344-066.jpg']);
// The lookup failure is not cached either: a repeat tap retries it.
acmeFails = false;
stubs.createdDrafts.length = 0;
const retriedCard = h.handleBulkOptOutClick({ parameters: { messageId: 'bulk-msg-10' } }).navigation.pushed;
check('a repeat tap retries the errored piece and drafts it',
  stubs.createdDrafts.length === 1 &&
  stubs.createdDrafts[0].recipient === 'privacy@acmehealth.example');
check('the retried run lists both pieces as draft created',
  (allText(retriedCard).match(/Draft created/g) || []).length === 2);
stubs.geminiReply = baseGeminiReply;

// --- Back to digest pops the results card ---
const backResponse = h.handleBulkBackToDigest({});
check('Back to digest pops the results card', backResponse.navigation.popped === true);

// The results card's Back button calls the bulk back handler.
check('results card Back button calls the bulk back handler',
  !!findButton(resultCard, 'handleBulkBackToDigest'));

finish('opt out from all');
