// Regression smoke test — the earlier home-card, key-box, and
// registries-menu behavior still holds after the review fixes.
//
// Run with: node tests/test-regression-smoke.js
const h = require('./harness');
const { check, finish, allWidgets, allText, stubs } = h;

// Home card builds and no longer carries the Email Lookup section —
// the key settings moved to the ⋮ menu ("Email Lookup"). No Registries
// section on the home card either; those live in the menu too.
let home = h.buildHomepageCard_();
check('home card builds', !!home);
check('home card has no Email Lookup section',
  !home.sections.some((s) => s.header === 'Email Lookup'));
check('home card has no Registries section',
  !home.sections.some((s) => s.header.indexOf('Registries') === 0));

// The lookup card (⋮ menu) carries the section instead, with the same
// key-box hide: no key set -> input + Save; key saved -> neither, Clear stays.
const lookupResp = h.handleOpenLookupCard({});
const lookupCard = lookupResp.navigation.pushed;
check('lookup menu opens a card', !!lookupCard);
let lookup = lookupCard.sections.find((s) => s.header === 'Email Lookup');
check('lookup card has Email Lookup section', !!lookup);
check('the word Optional is gone from the lookup card',
  (lookupCard.header.title || '').indexOf('Optional') === -1 &&
  (lookupCard.header.subtitle || '').indexOf('Optional') === -1 &&
  allText(lookupCard).indexOf('Optional') === -1 &&
  !lookupCard.sections.some((s) => (s.header || '').indexOf('Optional') !== -1));
check('lookup card text names the key and the free grounded searches',
  lookup.widgets.some((w) => w.kind === 'textParagraph' &&
    w.text.indexOf('Gemini API key') !== -1 &&
    w.text.indexOf('5,000 free grounded searches') !== -1));
check('no key: input box present',
  lookup.widgets.some((w) => w.kind === 'textInput' && w.fieldName === 'lookupApiKey'));
check('no key: Save button present',
  lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Save Gemini API Key'));
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
lookup = h.buildLookupCard_().sections.find((s) => s.header === 'Email Lookup');
check('key saved: input box hidden',
  !lookup.widgets.some((w) => w.kind === 'textInput'));
check('key saved: Save button hidden',
  !lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Save Gemini API Key'));
check('key saved: Clear Saved Key present',
  lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Clear Saved Key'));
check('key saved: status says key saved',
  lookup.widgets.some((w) => w.kind === 'textParagraph' && w.text.indexOf('Status: key saved.') !== -1));
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');

// Registries menu: four registries, including the National Do Not Mail List.
const resp = h.handleOpenRegistriesCard({});
const pushed = resp.navigation.pushed;
const regSec = pushed.sections.find((s) => s.header === 'Registries (One Registration Reaches Many Senders)');
const labels = regSec.widgets.filter((w) => w.kind === 'decoratedText').map((w) => w.topLabel);
check('registries menu lists 4 entries', labels.length === 4);
check('registries menu includes National Do Not Mail List', labels.includes('National Do Not Mail List'));
check('National Do Not Mail List opens the mail preference URL',
  regSec.widgets.some((w) => w.topLabel === 'National Do Not Mail List' && w.button && w.button.openLink.url === 'https://www.directmail.com/mail_preference/'));

// The "How mail opt-outs work" banner and the timing note are one
// combined paragraph now: no federal registry, the four registries
// below or a direct contact, the timing with the pre-printed reason,
// and the existing-customer rule — each said once.
check('registries menu carries the combined How mail opt-outs work text',
  regSec.widgets.some((w) => w.kind === 'textParagraph' &&
    w.text.indexOf('How mail opt-outs work:') !== -1 &&
    w.text.indexOf('no federal do-not-mail registry') !== -1 &&
    w.text.indexOf('four national registries below') !== -1 &&
    w.text.indexOf('several weeks (catalogs up to 90 days)') !== -1 &&
    w.text.indexOf('mail runs are pre-printed') !== -1 &&
    w.text.indexOf('must go to that company directly') !== -1));
check('registries intro carries the Current Resident note',
  regSec.widgets.some((w) => w.kind === 'textParagraph' &&
    w.text.indexOf('Mail addressed to you by name as "or Current Resident" can be opted out of through the national registries below, or by asking the sender directly.') !== -1));
const regText = regSec.widgets.map((w) => w.text || '').join(' ');
check('the 90-day timing is stated only once on the card',
  (regText.match(/up to 90 days/g) || []).length === 1);
check('the timing note label is gone',
  regText.indexOf('Timing note:') === -1);
// The timing repeats that used to sit next to the Open buttons are
// gone too — the intro paragraph covers timing for all four.
check('DMAchoice description no longer repeats the timing',
  regText.indexOf('allow weeks to 90 days') === -1);
check('CatalogChoice description no longer repeats the timing',
  regText.indexOf('allow up to 90 days to take effect') === -1);

// The sample digest still parses the same way — and the package HTML in
// it is ignored now: no packages field on the parsed digest, and the
// card subtitle is just the mailpiece count.
const digest = h.testParseDigestHtml();
check('sample digest still parses to 4 mailpieces', digest.mailpieces.length === 4);
check('parsed digest has no packages field', digest.packages === undefined);
check('parsed counts have no packages field', digest.counts.packages === undefined);
const digestCard = h.buildDigestCard_(digest, { messageId: 'm1' });
check('digest card subtitle is just the mailpiece count',
  digestCard.header.subtitle === '4 mailpieces');
check('digest card has no Packages section',
  !digestCard.sections.some((s) => (s.header || '').indexOf('Packages') === 0));
check('digest card no longer carries the How mail opt-outs work banner',
  allText(digestCard).indexOf('How mail opt-outs work:') === -1);
const valpak = digest.mailpieces.find((p) => p.senderName === 'Valpak');
check('Valpak piece still flagged junk', valpak && valpak.isJunk === true);

// Giant Food Stores is web-form only: info@giantfoodstores.com bounces
// (550 5.4.1, Dec 24, 2026). There is no directory entry any more, so
// the card runs the lookup like every other sender — and with nothing
// published, it finds nothing and offers the registries instead of a
// draft to the dead address.
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.geminiReply = null;
stubs.geminiCalls = 0;
const giantCard = h.buildSenderOptOutCard_({
  senderName: 'Giant Food Stores',
  hasExplicitSender: 'true',
  returnAddress: '',
  isJunk: 'false',
  isCurrentResident: 'false',
  isRealScan: 'false',
  messageId: 'msg-1',
});
check('Giant card runs the lookup, not a hardcoded entry', stubs.geminiCalls > 0);
check('Giant card is the web opt-out card, not the email card',
  giantCard.header.subtitle === 'Direct mail / web opt-out');
check('Giant card has no email-draft section',
  !giantCard.sections.some((s) => s.header === 'Email Opt-Out Draft'));
check('Giant card offers no draft to the dead address',
  !allWidgets(giantCard).some((w) => w.composeAction && w.composeAction.parameters &&
    w.composeAction.parameters.recipient === 'info@giantfoodstores.com'));
check('Giant card says no published email or page was found',
  h.allText(giantCard).indexOf('No published contact email or web opt-out page was found') !== -1);
check('Giant card has no hardcoded Privacy Center button',
  !allWidgets(giantCard).some((w) => w.kind === 'textButton' && w.openLink &&
    w.openLink.url === 'https://giantfoodstores.com/privacy-center'));
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');

finish('regression smoke');
