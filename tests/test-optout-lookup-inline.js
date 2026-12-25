// The email lookup runs when the opt-out card opens — there is no
// "Find Contact Email" button anymore, and the results land on the card
// itself, below the return address / opt-out form section. Jeremy's
// example: Capital One shows the OptOutPrescreen form on top and the
// lookup results below it.
// Run: node tests/test-optout-lookup-inline.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText, findButton, stubs } = h;

stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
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
check('Capital One card shows the OptOutPrescreen form button',
  !!allWidgets(card).find((w) => w.text === 'Open Official Opt-Out Form'));
check('Capital One card shows the lookup result section',
  headers.indexOf('Found by search, not checked') !== -1);
check('OptOutPrescreen section comes before the lookup results',
  headers.indexOf('No Known Email Contact') !== -1 &&
  headers.indexOf('No Known Email Contact') < headers.indexOf('Found by search, not checked'));
check('card never offers the return address as the action',
  !headers.some((hh) => (hh || '').indexOf('Use Return Address') !== -1));
check('card never offers a phone number',
  text.indexOf('phone') === -1);
check('lookup email is shown as text',
  text.indexOf('privacy@capitalone.com') !== -1);
check('lookup source page is a button, not plain text',
  !!allWidgets(card).find((w) => w.text === 'Open Source Page' && w.openLink && w.openLink.url === 'https://www.capitalone.com/contact') &&
  text.indexOf('https://www.capitalone.com/contact') === -1);
check('lookup warns before the Use This Email button',
  text.indexOf("Check this address on the company's site first.") !== -1 &&
  text.indexOf("Check this address on the company's site first.") < text.indexOf('Use This Email'));
check('lookup offers Use This Email', !!findButton(card, 'handleCreateOptOutDraft'));
check('found card still shows the manual email box',
  !!allWidgets(card).find((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// The lookup asks for a physical-mail opt-out page, not an email
// unsubscribe page (Capital One's lookup page was email-only).
const lastGemini = stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1];
const promptText = JSON.parse(lastGemini.payload).contents[0].parts[0].text;
check('lookup prompt asks for a physical-mail opt-out page',
  promptText.indexOf('physical mail') !== -1);
check('lookup prompt excludes email unsubscribes',
  promptText.indexOf('not unsubscribing from emails') !== -1);

// No published email found: the manual email box is hidden — there is
// nothing to draft to, and the box would only invite a guessed address.
stubs.userProps.deleteProperty('DU_LOOKUP_capital one');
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
stubs.userProps.deleteProperty('DU_LOOKUP_capital one');
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://www.capitalone.com/help-center/contact-us/unsubscribe-from-emails/' };
const pageOnlyCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('page-only card links the opt-out page as a button',
  !!allWidgets(pageOnlyCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://www.capitalone.com/help-center/contact-us/unsubscribe-from-emails/'));
check('page-only card shows no page address as plain text',
  allText(pageOnlyCard).indexOf('https://www.capitalone.com/help-center/contact-us/unsubscribe-from-emails/') === -1);
check('page-only card hides the manual email box',
  !allWidgets(pageOnlyCard).some((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// The lookup page is the same page the card already opens with a button
// above (OptOutPrescreen, the directory webUrl — the lookup returned it
// without the trailing slash): the section points to the button instead
// of printing the same address twice.
stubs.userProps.deleteProperty('DU_LOOKUP_capital one');
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://www.optoutprescreen.com' };
const samePageCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('same-page card points to the opt-out button above',
  allText(samePageCard).indexOf('Use the official opt-out form button above') !== -1);
check('same-page card does not repeat the address as text',
  allText(samePageCard).indexOf('https://www.optoutprescreen.com') === -1);

// Same dedup in the found section: the opt-out page line points to the
// button above instead of printing the address again.
stubs.userProps.deleteProperty('DU_LOOKUP_capital one');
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
check('found section points to the opt-out button above for the same page',
  allText(foundSamePageCard).indexOf('Opt-out page: use the official opt-out form button above') !== -1);
check('found section adds no second opt-out page button for the same page',
  !allWidgets(foundSamePageCard).some((w) => w.text === 'Open Opt-Out Page'));

// No key: the card says so and offers the home card, instead of
// silently showing no lookup section.
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.userProps.deleteProperty('DU_LOOKUP_capital one');
const noKeyCard = h.buildSenderOptOutCard_({
  senderName: 'Capital One', hasExplicitSender: 'true',
  returnAddress: 'P.O. Box 85149, Richmond, VA 23295-0001',
  isRealScan: 'true', messageId: 'm1',
});
check('no-key card says the lookup needs a Gemini key',
  allText(noKeyCard).indexOf('Email lookup needs your own Gemini API key') !== -1);
check('no-key card offers the home card', !!findButton(noKeyCard, 'handleOpenHomepage'));
check('no-key card still shows the manual email box',
  !!allWidgets(noKeyCard).find((w) => w.kind === 'textInput' && w.fieldName === 'customRecipientEmail'));

// A sender with a known email contact never runs the lookup at all.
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
check('known-email card runs no lookup', stubs.geminiCalls === 0);
check('known-email card still offers the draft', !!findButton(knownCard, 'handleCreateOptOutDraft'));

finish('opt-out lookup runs inline');
