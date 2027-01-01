// The email lookup runs when the opt-out card opens — there is no
// "Find Contact Email" button anymore, and the results land on the card
// itself, below the return address section. There is no hardcoded
// company directory any more: every sender goes through the lookup,
// and any opt-out page the lookup finds is shown as a button.
// Run: node tests/test-optout-lookup-inline.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText, findButton, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.geminiReply = {
  email: 'privacy@capitalone.com',
  sourceUrl: 'https://www.capitalone.com/contact',
  optOutPageUrl: 'https://www.capitalone.com/opt-out',
};

const card = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
const headers = card.sections.map((s) => s.header || '');
const text = allText(card);

check('opt-out card has no Find Contact Email button',
  !findButton(card, 'handleFindCompanyEmailClick'));
// The timing note moved to the Registries menu card.
check('opt-out card no longer carries the timing note',
  text.indexOf('Timing note:') === -1);
check('Capital One card has no hardcoded opt-out form button',
  !allWidgets(card).find((w) => w.text === 'Open Official Opt-Out Form'));
check('Capital One card shows the lookup result section',
  headers.indexOf('Found by search, not checked') !== -1);
check('Email Opt-Out section comes before the lookup results',
  headers.indexOf('Email Opt-Out') !== -1 &&
  headers.indexOf('Email Opt-Out') < headers.indexOf('Found by search, not checked'));
check('card never offers the return address as the action',
  !headers.some((hh) => (hh || '').indexOf('Use Return Address') !== -1));
check('card never offers a phone number',
  text.indexOf('phone') === -1);
check('lookup email is shown as text',
  text.indexOf('privacy@capitalone') !== -1);
check('lookup source page is a button, not plain text',
  !!allWidgets(card).find((w) => w.text === 'Open Source Page' && w.openLink && w.openLink.url === 'https://www.capitalone.com/contact') &&
  text.indexOf('/contact') === -1);
check('lookup warns before the Use This Email button',
  text.indexOf("Check this address on the company's site first.") !== -1 &&
  text.indexOf("Check this address on the company's site first.") < text.indexOf('Use This Email'));
check('lookup offers Use This Email', !!findButton(card, 'handleCreateOptOutDraft'));
check('found card never shows the manual email box',
  !allWidgets(card).some((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// The lookup asks for a physical-mail opt-out page, not an email
// unsubscribe page (Capital One's lookup page was email-only).
const lastGemini = stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1];
const promptText = JSON.parse(lastGemini.payload).contents[0].parts[0].text;
check('lookup prompt asks for a physical-mail opt-out page',
  promptText.indexOf('physical mail') !== -1);
check('lookup prompt excludes email unsubscribes',
  promptText.indexOf('not unsubscribing from emails') !== -1);

// No published email found: the card says so. The manual email box is
// never shown for any company — a typed-in address would be a guess, and
// the lookup (with its second pass) is the way an address gets onto the
// card.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: '' };
const notFoundCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('not-found card says no published email or web opt-out page',
  allText(notFoundCard).indexOf('No published contact email or web opt-out page was found') !== -1);
check('not-found card points to the registries, not to phone or mail',
  allText(notFoundCard).indexOf("registries in the add-on's ⋮ menu") !== -1 &&
  allText(notFoundCard).indexOf('phone') === -1);
const notFoundHeaders = notFoundCard.sections.map((s) => s.header || '');
check('not-found card header never says Use Return Address',
  !notFoundHeaders.some((hh) => hh.indexOf('Use Return Address') !== -1));
check('not-found card hides the manual email box',
  !allWidgets(notFoundCard).some((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));
check('not-found card hides the manual draft button',
  !allWidgets(notFoundCard).some((w) => (w.text || '') === 'Create Draft to This Email'));

// Page-only (an opt-out page, no email): the box is hidden too.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://www.capitalone.com/help-center/contact-us/unsubscribe-from-emails/' };
const pageOnlyCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('page-only card links the opt-out page as a button',
  !!allWidgets(pageOnlyCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://www.capitalone.com/help-center/contact-us/unsubscribe-from-emails/'));
check('page-only card shows no page address as plain text',
  allText(pageOnlyCard).indexOf('unsubscribe-from-emails') === -1);
check('page-only card hides the manual email box',
  !allWidgets(pageOnlyCard).some((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// The lookup page is always shown as a button now: there is no
// hardcoded form button above it to dedupe against any more.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://www.optoutprescreen.com' };
const samePageCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('page-only card links the opt-out page as a button',
  !!allWidgets(samePageCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://www.optoutprescreen.com'));

// Same in the found section: the opt-out page gets its own button.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
stubs.geminiReply = {
  email: 'privacy@capitalone.com',
  sourceUrl: 'https://www.capitalone.com/contact',
  optOutPageUrl: 'https://www.optoutprescreen.com/',
};
const foundSamePageCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('found section links the opt-out page as a button',
  !!allWidgets(foundSamePageCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://www.optoutprescreen.com/'));

// No key: the card says so and offers the Email Lookup card in the
// ⋮ menu, instead of silently showing no lookup section.
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
const noKeyCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('no-key card says the lookup needs a Gemini key',
  allText(noKeyCard).indexOf('Email lookup needs your own Gemini API key') !== -1);
check('no-key card offers the Email Lookup menu card', !!findButton(noKeyCard, 'handleOpenLookupCard'));
check('no-key card never shows the manual email box',
  !allWidgets(noKeyCard).some((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// No hardcoded email contacts any more: every sender runs the lookup,
// including ones the old directory used to know (AARP).
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.geminiReply = {
  email: 'privacy@capitalone.com',
  sourceUrl: 'https://www.capitalone.com/contact',
  optOutPageUrl: 'https://www.capitalone.com/opt-out',
};
stubs.geminiCalls = 0;
const knownCard = h.buildSenderOptOutCard_({
  senderName: 'AARP', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
check('every sender runs the lookup now', stubs.geminiCalls > 0);
check('looked-up card still offers the draft', !!findButton(knownCard, 'handleCreateOptOutDraft'));

// The two sentences are gone from the opt-out card: no "read from the
// envelope scan" note, and no "only used to identify the company" note
// under the return address — the address is shown, nothing more.
stubs.geminiReply = {
  email: 'privacy@capitalone.com',
  sourceUrl: 'https://www.capitalone.com/contact',
  optOutPageUrl: 'https://www.capitalone.com/opt-out',
};
const plainCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true', senderFromOcr: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('opt-out card carries neither removed sentence',
  allText(plainCard).indexOf('read from the envelope scan') === -1 &&
  allText(plainCard).indexOf('only used to identify the company') === -1);
check('opt-out card still shows the return address itself',
  allText(plainCard).indexOf('P.O. Box 85149, Richmond, VA 23295-0001') !== -1);

// A 429 is a rate limit, not a permissions problem: the card reminds
// the user what the limit is (the free key, about 15 requests a
// minute), to wait a minute, and to tap Opt out again — with no
// re-authorization line.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = () => { throw new Error('Gemini API returned HTTP 429'); };
const rateCard = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
const rateText = allText(rateCard);
check('a 429 reminds the user of the minute: free key, ~15 a minute, wait and tap Opt out again',
  rateText.indexOf('Email lookup failed: Gemini lookup failed: Gemini API returned HTTP 429') !== -1 &&
  rateText.indexOf('The Gemini rate limit was hit — the free key allows about 15 requests a minute. Wait a minute and tap Opt out again; nothing is stuck.') !== -1);
check('a 429 carries no re-authorization line',
  rateText.indexOf('re-authorizing') === -1);

// Auth failures still get the re-authorization line.
stubs.geminiReply = () => { throw new Error('Gemini API returned HTTP 403'); };
const authCard = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
check('a 403 keeps the re-authorization line',
  allText(authCard).indexOf('re-authorizing with the new scope') !== -1 &&
  allText(authCard).indexOf('rate limit') === -1);
stubs.geminiReply = () => { throw new Error('Gemini API returned HTTP 401'); };
const auth401Card = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
check('a 401 keeps the re-authorization line',
  allText(auth401Card).indexOf('re-authorizing with the new scope') !== -1);

// Any other error gets no extra line at all.
stubs.geminiReply = () => { throw new Error('Gemini API returned HTTP 500'); };
const otherCard = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
const otherText = allText(otherCard);
check('a non-auth, non-rate-limit error gets no extra line',
  otherText.indexOf('Email lookup failed: Gemini lookup failed: Gemini API returned HTTP 500') !== -1 &&
  otherText.indexOf('re-authorizing') === -1 &&
  otherText.indexOf('rate limit') === -1);

// A failed lookup is never cached: the same card, reopened with the
// lookup working, shows the found result instead of the old error.
stubs.geminiReply = () => { throw new Error('Gemini API returned HTTP 429'); };
const failedFirst = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
check('first tap with a failing lookup shows the error',
  allText(failedFirst).indexOf('The Gemini rate limit was hit') !== -1);
stubs.geminiReply = {
  email: 'privacy@acme.example',
  sourceUrl: 'https://acme.example/contact',
  optOutPageUrl: '',
};
const retriedCard = h.buildSenderOptOutCard_({
  senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '',
  isRealScan: 'false', messageId: 'm1',
});
check('a re-tap after a failed lookup retries and finds the email',
  allText(retriedCard).indexOf('Found by search, not checked') !== -1 &&
  allText(retriedCard).indexOf('privacy@acme.example') !== -1);

finish('opt-out lookup runs inline');
