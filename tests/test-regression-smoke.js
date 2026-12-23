// Regression smoke test — the earlier home-card, key-box, and
// registries-menu behavior still holds after the review fixes.
//
// Run with: node tests/test-regression-smoke.js
const h = require('./harness');
const { check, finish, allWidgets, stubs } = h;

// Home card builds and still has the Email Lookup section, no Registries.
let home = h.buildHomepageCard_();
check('home card builds', !!home);
check('home card has Email Lookup section',
  home.sections.some((s) => s.header === 'Email Lookup (Optional)'));
check('home card has no Registries section',
  !home.sections.some((s) => s.header.indexOf('Registries') === 0));

// Key-box hide: no key set -> input + Save; key saved -> neither, Clear stays.
let lookup = home.sections.find((s) => s.header === 'Email Lookup (Optional)');
check('no key: input box present',
  lookup.widgets.some((w) => w.kind === 'textInput' && w.fieldName === 'lookupApiKey'));
check('no key: Save button present',
  lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Save Gemini API Key'));
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
home = h.buildHomepageCard_();
lookup = home.sections.find((s) => s.header === 'Email Lookup (Optional)');
check('key saved: input box hidden',
  !lookup.widgets.some((w) => w.kind === 'textInput'));
check('key saved: Save button hidden',
  !lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Save Gemini API Key'));
check('key saved: Clear Saved Key present',
  lookup.widgets.some((w) => w.kind === 'textButton' && w.text === 'Clear Saved Key'));
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');

// Registries menu: four registries, including DirectMail.com.
const resp = h.handleOpenRegistriesCard({});
const pushed = resp.navigation.pushed;
const regSec = pushed.sections.find((s) => s.header === 'Registries (One Registration Reaches Many Senders)');
const labels = regSec.widgets.filter((w) => w.kind === 'decoratedText').map((w) => w.topLabel);
check('registries menu lists 4 entries', labels.length === 4);
check('registries menu includes DirectMail.com', labels.includes('DirectMail.com'));
check('DirectMail.com opens the mail preference URL',
  regSec.widgets.some((w) => w.topLabel === 'DirectMail.com' && w.button && w.button.openLink.url === 'https://www.directmail.com/mail_preference/'));

// The sample digest still parses the same way.
const digest = h.testParseDigestHtml();
check('sample digest still parses to 4 mailpieces', digest.mailpieces.length === 4);
check('sample digest still finds 1 package', digest.packages.length === 1);
const valpak = digest.mailpieces.find((p) => p.senderName === 'Valpak');
check('Valpak piece still flagged junk', valpak && valpak.isJunk === true);

finish('regression smoke');
