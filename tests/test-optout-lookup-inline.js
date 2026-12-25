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
  headers.indexOf('No Known Email Contact — Use Return Address') !== -1 &&
  headers.indexOf('No Known Email Contact — Use Return Address') < headers.indexOf('Found by search, not checked'));
check('lookup email and source are shown as plain text',
  text.indexOf('privacy@capitalone.com') !== -1 && text.indexOf('https://www.capitalone.com/contact') !== -1);
check('lookup warns before the Use This Email button',
  text.indexOf("Check this address on the company's site first.") !== -1 &&
  text.indexOf("Check this address on the company's site first.") < text.indexOf('Use This Email'));
check('lookup offers Use This Email', !!findButton(card, 'handleCreateOptOutDraft'));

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
