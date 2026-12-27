// Fix 1 — unnamed envelope scans.
//
// The digest parser names a scan with no sender "Envelope Scan #N". That
// placeholder must never reach an email greeting or a contact lookup:
// the opt-out card asks for the company name first, and a confirmed OCR
// match (or the OCR return address) is carried into the opt-out and
// lookup steps instead.
//
// Run with: node tests/test-fix1-unnamed-scans.js
const h = require('./harness');
const { check, finish, allWidgets, allText, findButton, stubs } = h;

const digest = h.testParseDigestHtml();
check('sample digest parses to 4 mailpieces', digest.mailpieces.length === 4);
const unnamed = digest.mailpieces.find((p) => !p.hasExplicitSender);
check('sample has an unnamed scan piece', !!unnamed);
check('unnamed piece sender is a placeholder', /^Envelope Scan #/.test(unnamed.senderName));
check('unnamed piece scan filename is known', unnamed.scanFilename === '778899001122-058.jpg');

// 1a. The digest card's Opt out button flags the piece as unnamed.
const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const optOutButtons = allWidgets(card).filter((w) => w.kind === 'textButton' && w.onClickAction && w.onClickAction.functionName === 'handleOptOutClick');
check('digest card has one Opt out button per mailpiece', optOutButtons.length === 4);
const optOut = optOutButtons.find((b) => b.onClickAction.parameters.senderName === 'Envelope Scan #2');
check('digest card has an Opt out button for the unnamed piece', !!optOut);
check('Opt out params mark the piece unnamed', optOut && optOut.onClickAction.parameters.hasExplicitSender === 'false');

// 1b. The opt-out card asks for the company name instead of using the placeholder.
const unnamedCard = h.buildSenderOptOutCard_({
  senderName: 'Envelope Scan #2',
  hasExplicitSender: 'false',
  returnAddress: 'P.O. Box 99, Largo, FL 33773',
  isJunk: 'false',
  isCurrentResident: 'false',
  isRealScan: 'true',
  messageId: 'msg-1',
});
check('unnamed opt-out card is the name-entry card', unnamedCard.header.title === 'Opt Out: Unnamed Envelope Scan');
const nameInput = allWidgets(unnamedCard).find((w) => w.kind === 'textInput' && w.fieldName === 'companyName');
check('unnamed card has a company-name input', !!nameInput);
check('unnamed card shows the OCR/digest return address', allText(unnamedCard).indexOf('P.O. Box 99, Largo, FL 33773') !== -1);
check('unnamed card offers no draft button', !findButton(unnamedCard, 'handleCreateOptOutDraft'));
check('unnamed card never shows the placeholder as a name', allText(unnamedCard).indexOf('Envelope Scan #2') === -1);

// 1c. Typing a company name continues to the real opt-out card, carrying the address.
const continued = h.handleSetSenderNameAndContinue({
  formInput: { companyName: 'Acme Corp' },
  parameters: {
    returnAddress: 'P.O. Box 99, Largo, FL 33773',
    isJunk: 'false',
    isCurrentResident: 'false',
    isRealScan: 'true',
    messageId: 'msg-1',
    scanFilename: '778899001122-058.jpg',
  },
});
const nextCard = continued.navigation.updated;
check('set-name handler updates to the opt-out card', !!nextCard);
check('continued card is titled for the typed name', nextCard && nextCard.header.title === 'Opt Out: Acme Corp');
check('continued card has no Find Contact Email button', !findButton(nextCard, 'handleFindCompanyEmailClick'));
check('continued card runs the lookup automatically',
  allText(nextCard).indexOf('Email lookup needs your own Gemini API key') !== -1);
const emptyName = h.handleSetSenderNameAndContinue({ formInput: { companyName: '   ' }, parameters: {} });
check('empty company name is rejected with a notification', !!emptyName.notification);

// 1d. The draft greeting never uses a placeholder, even if one slips through.
check('draft body greets a real name',
  h.buildOptOutEmailBody_('Acme Corp', 'Alex Morgan', '123 Main St').indexOf('Hello Acme Corp Privacy') === 0);
check('draft body falls back for a placeholder name',
  h.buildOptOutEmailBody_('Envelope Scan #2', 'Alex Morgan', '123 Main St').indexOf('Hello Marketing Department Privacy') === 0);
check('draft body falls back for an empty name',
  h.buildOptOutEmailBody_('', 'Alex Morgan', '123 Main St').indexOf('Hello Marketing Department Privacy') === 0);

// 1e. A confirmed OCR match enriches the digest card: the piece gets a
// real name and the OCR return address, and the Opt out flow uses them.
stubs.userCache.put(
  'DU_OCR_msg-1_778899001122-058.jpg',
  JSON.stringify({
    text: 'VALPAK 8605 Largo Lakes Dr Largo, FL 33773',
    returnAddress: 'Valpak Coupons\n8605 Largo Lakes Dr\nLargo, FL 33773',
    matchedSender: 'Valpak',
    isJunk: false, isCurrentResident: false, isPrstStd: false, junkReasons: [],
  }),
  21600
);
const enriched = h.buildDigestCard_(h.testParseDigestHtml(), { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
const enrichedButtons = allWidgets(enriched).filter((w) => w.kind === 'textButton' && w.onClickAction && w.onClickAction.functionName === 'handleOptOutClick');
// Two Valpak buttons now exist (the digest's own Valpak campaign and the
// enriched unnamed scan); pick the OCR-enriched one.
const enrichedOptOut = enrichedButtons.find((b) => b.onClickAction.parameters.senderName === 'Valpak' && b.onClickAction.parameters.senderFromOcr === 'true');
check('OCR-enriched Opt out uses the matched sender name',
  enrichedOptOut && enrichedOptOut.onClickAction.parameters.senderName === 'Valpak');
check('OCR-enriched Opt out marks the piece named',
  enrichedOptOut && enrichedOptOut.onClickAction.parameters.hasExplicitSender === 'true');
check('OCR-enriched Opt out carries the OCR return address',
  enrichedOptOut && enrichedOptOut.onClickAction.parameters.returnAddress.indexOf('8605 Largo Lakes Dr') !== -1);
const enrichedCard = h.buildSenderOptOutCard_({
  senderName: 'Valpak',
  hasExplicitSender: 'true',
  senderFromOcr: 'true',
  returnAddress: 'Valpak Coupons\n8605 Largo Lakes Dr\nLargo, FL 33773',
  isJunk: 'false', isCurrentResident: 'false', isRealScan: 'true', messageId: 'msg-1',
});
check('opt-out card no longer notes the name came from the scan',
  allText(enrichedCard).indexOf('read from the envelope scan') === -1);

// 1f. The lookup never runs for a placeholder sender name: the
// opt-out card asks for the company name first, and no Gemini call
// happens even with a key set.
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
stubs.geminiCalls = 0;
const placeholderCard = h.buildSenderOptOutCard_({
  senderName: 'Envelope Scan #2', hasExplicitSender: 'false', returnAddress: '', isRealScan: 'true', messageId: 'msg-1',
});
check('placeholder opt-out card is the name-entry card',
  placeholderCard.header.title === 'Opt Out: Unnamed Envelope Scan');
check('placeholder opt-out card runs no lookup', stubs.geminiCalls === 0);
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.geminiReply = null;

finish('fix 1 (unnamed scans)');
