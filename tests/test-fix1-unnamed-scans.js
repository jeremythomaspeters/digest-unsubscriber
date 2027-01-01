// Fix 1 — unnamed envelope scans.
//
// The digest parser names a scan with no sender "Envelope Scan #N". That
// placeholder must never reach an email greeting or a contact lookup:
// the opt-out card says the sender could not be identified and offers
// no opt-out action for the piece, and a confirmed OCR match (or the
// OCR return address) is carried into the opt-out and lookup steps
// instead. The user is never asked to type the company name (Jan 2027).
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

// 1b. The opt-out card says the sender could not be identified and
// offers no opt-out action — and never asks for the company name.
const unnamedCard = h.buildSenderOptOutCard_({
  senderName: 'Envelope Scan #2',
  hasExplicitSender: 'false',
  returnAddress: 'P.O. Box 99, Largo, FL 33773',
  isJunk: 'false',
  isCurrentResident: 'false',
  isRealScan: 'true',
  messageId: 'msg-1',
});
check('unnamed opt-out card is the unnamed card', unnamedCard.header.title === 'Opt Out: Unnamed Envelope Scan');
check('unnamed card says the sender could not be identified',
  allText(unnamedCard).indexOf('There is no opt-out action for this piece.') !== -1);
check('unnamed card has no company-name input',
  !allWidgets(unnamedCard).find((w) => w.kind === 'textInput' && w.fieldName === 'companyName'));
check('unnamed card has no Continue button', !findButton(unnamedCard, 'handleSetSenderNameAndContinue'));
check('unnamed card shows the OCR/digest return address', allText(unnamedCard).indexOf('P.O. Box 99, Largo, FL 33773') !== -1);
check('unnamed card offers no draft button', !findButton(unnamedCard, 'handleCreateOptOutDraft'));
check('unnamed card never shows the placeholder as a name', allText(unnamedCard).indexOf('Envelope Scan #2') === -1);

// 1c. There is no name-entry path anymore: the handler is gone, and the
// unnamed card has no button that could lead to an opt-out.
check('set-name handler no longer exists', typeof h.handleSetSenderNameAndContinue === 'undefined');
check('unnamed card has no buttons at all',
  allWidgets(unnamedCard).filter((w) => w.kind === 'textButton').length === 0);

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
// opt-out card states there is no opt-out action, and no Gemini call
// happens even with a key set.
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
stubs.geminiCalls = 0;
const placeholderCard = h.buildSenderOptOutCard_({
  senderName: 'Envelope Scan #2', hasExplicitSender: 'false', returnAddress: '', isRealScan: 'true', messageId: 'msg-1',
});
check('placeholder opt-out card is the unnamed card',
  placeholderCard.header.title === 'Opt Out: Unnamed Envelope Scan');
check('placeholder opt-out card runs no lookup', stubs.geminiCalls === 0);
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.geminiReply = null;

finish('fix 1 (unnamed scans)');
