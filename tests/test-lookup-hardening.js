// Lookup hardening: negative-result caching and cache pruning, the
// fallback-email filter, nested return-address tags, non-USPS digest
// rejection, and Gemini model-deprecation (HTTP 404) handling.
//
// Run with: node tests/test-lookup-hardening.js
const h = require('./harness');
const { check, finish, stubs } = h;

function clearLookupCache() {
  const all = stubs.userProps.getProperties();
  Object.keys(all).forEach((k) => {
    // Cache entries only: the API key shares the DU_LOOKUP_ prefix
    // and is not a cache entry.
    if (k.indexOf('DU_LOOKUP_') === 0 && k !== 'DU_LOOKUP_API_KEY') stubs.userProps.deleteProperty(k);
  });
}
function seedLookup(key, entry) {
  stubs.userProps.setProperty('DU_LOOKUP_' + key, JSON.stringify(entry));
}
function lookupKeys() {
  // Cache entries only: the API key shares the DU_LOOKUP_ prefix.
  return Object.keys(stubs.userProps.getProperties())
    .filter((k) => k.indexOf('DU_LOOKUP_') === 0 && k !== 'DU_LOOKUP_API_KEY');
}
function setupKeyAndProfile() {
  stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
  stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
  stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
}

// --- Negative caching: not_found ---

setupKeyAndProfile();
clearLookupCache();
stubs.geminiReply = () => null;
stubs.geminiGroundingUrls = [];
stubs.geminiCalls = 0;
let r = h.lookupCompanyEmail_('Acme', '');
check('both passes empty returns not_found and makes two Gemini calls',
  r.status === 'not_found' && stubs.geminiCalls === 2);
check('not_found result is cached',
  h.getLookupCache_('acme') !== null && h.getLookupCache_('acme').status === 'not_found');
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('cached not_found is returned directly with no new Gemini call',
  r.status === 'not_found' && r.cached === true && stubs.geminiCalls === 0);

// --- Negative caching: page_only ---

clearLookupCache();
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) return null;
  return { email: '', sourceUrl: '', optOutPageUrl: 'https://acme.com/opt-out' };
};
stubs.geminiGroundingUrls = ['https://acme.com/opt-out'];
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('page_only result is returned and cached',
  r.status === 'page_only' && r.pageUrl === 'https://acme.com/opt-out' &&
  h.getLookupCache_('acme') !== null && h.getLookupCache_('acme').status === 'page_only');
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('cached page_only is returned directly with no new Gemini call',
  r.status === 'page_only' && r.cached === true &&
  r.pageUrl === 'https://acme.com/opt-out' && stubs.geminiCalls === 0);
stubs.geminiGroundingUrls = [];

// --- Negative TTL: 24 hours ---

clearLookupCache();
seedLookup('acme', { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false, savedAt: Date.now() - 25 * 60 * 60 * 1000 });
check('25-hour-old not_found entry is treated as expired', h.getLookupCache_('acme') === null);
seedLookup('acme', { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false, savedAt: Date.now() - 23 * 60 * 60 * 1000 });
check('23-hour-old not_found entry is still used', h.getLookupCache_('acme') !== null);
seedLookup('acme', { status: 'page_only', email: '', sourceUrl: '', pageUrl: 'https://acme.com/opt-out', message: '', cached: false, savedAt: Date.now() - 25 * 60 * 60 * 1000 });
check('25-hour-old page_only entry is treated as expired', h.getLookupCache_('acme') === null);
seedLookup('acme', { status: 'page_only', email: '', sourceUrl: '', pageUrl: 'https://acme.com/opt-out', message: '', cached: false, savedAt: Date.now() - 23 * 60 * 60 * 1000 });
check('23-hour-old page_only entry is still used', h.getLookupCache_('acme') !== null);
seedLookup('acme', { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false, savedAt: Date.now() - 25 * 60 * 60 * 1000 });
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('expired not_found falls through to a fresh lookup',
  r.status === 'found' && r.email === 'help@acme.com' && stubs.geminiCalls === 1);

// --- Pruning: cap, oldest-first, expired-first ---

clearLookupCache();
for (let i = 0; i < 105; i++) {
  seedLookup('seed' + i, { status: 'found', email: 'e' + i + '@acme.test', sourceUrl: 'https://acme.test', pageUrl: '', message: '', cached: false, savedAt: Date.now() - i * 1000 });
}
check('105 seeded entries are over the cap', lookupKeys().length === 105);
h.setLookupCache_('probe', { status: 'found', email: 'probe@acme.test', sourceUrl: 'https://acme.test', pageUrl: '' });
const after = lookupKeys();
check('pruning on write keeps the store at the 100-entry cap', after.length === 100);
check('the new entry survives pruning', after.indexOf('DU_LOOKUP_probe') !== -1);
check('the oldest entries are pruned first',
  after.indexOf('DU_LOOKUP_seed104') === -1 && after.indexOf('DU_LOOKUP_seed103') === -1);
check('recent entries survive pruning', after.indexOf('DU_LOOKUP_seed0') !== -1);
check('pruning never deletes the saved API key',
  stubs.userProps.getProperty('DU_LOOKUP_API_KEY') === 'test-key');

clearLookupCache();
for (let i = 0; i < 99; i++) {
  seedLookup('fresh' + i, { status: 'found', email: 'e' + i + '@acme.test', sourceUrl: 'https://acme.test', pageUrl: '', message: '', cached: false, savedAt: Date.now() - i * 1000 });
}
for (let i = 0; i < 3; i++) {
  seedLookup('oldfound' + i, { status: 'found', email: 'o' + i + '@acme.test', sourceUrl: 'https://acme.test', pageUrl: '', message: '', cached: false, savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 });
}
for (let i = 0; i < 2; i++) {
  seedLookup('oldneg' + i, { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false, savedAt: Date.now() - 25 * 60 * 60 * 1000 });
}
stubs.userProps.setProperty('DU_LOOKUP_garbage', 'not-json');
check('99 fresh plus 6 expired entries are over the cap', lookupKeys().length === 105);
h.setLookupCache_('probe2', { status: 'found', email: 'probe2@acme.test', sourceUrl: 'https://acme.test', pageUrl: '' });
const after2 = lookupKeys();
check('expired entries are pruned before any fresh entry',
  after2.indexOf('DU_LOOKUP_oldfound0') === -1 && after2.indexOf('DU_LOOKUP_oldneg0') === -1 &&
  after2.indexOf('DU_LOOKUP_fresh98') !== -1);
check('a non-cache value under the prefix is never pruned',
  after2.indexOf('DU_LOOKUP_garbage') !== -1);
check('cache is at the cap after pruning expired entries (100 cache entries plus the untouched non-cache value)',
  after2.length === 101);
check('pruning never deletes the saved API key, even when it is the oldest entry',
  stubs.userProps.getProperty('DU_LOOKUP_API_KEY') === 'test-key');

// --- Pruning: future config keys under the prefix are never touched ---

clearLookupCache();
stubs.userProps.setProperty('DU_LOOKUP_FUTURE_SETTING', 'some-value');
stubs.userProps.setProperty('DU_LOOKUP_OTHER', JSON.stringify({ foo: 'bar' }));
stubs.userProps.setProperty('DU_LOOKUP_WEIRD', JSON.stringify({ status: 'mystery', savedAt: Date.now() }));
for (let i = 0; i < 105; i++) {
  seedLookup('fill' + i, { status: 'found', email: 'f' + i + '@acme.test', sourceUrl: 'https://acme.test', pageUrl: '', message: '', cached: false, savedAt: Date.now() - i * 1000 });
}
h.setLookupCache_('probe3', { status: 'found', email: 'probe3@acme.test', sourceUrl: 'https://acme.test', pageUrl: '' });
check('a future plain-string setting under the prefix survives pruning',
  stubs.userProps.getProperty('DU_LOOKUP_FUTURE_SETTING') === 'some-value');
check('a JSON value without a cache status survives pruning',
  stubs.userProps.getProperty('DU_LOOKUP_OTHER') === JSON.stringify({ foo: 'bar' }));
check('a JSON value with an unrecognized status survives pruning',
  JSON.parse(stubs.userProps.getProperty('DU_LOOKUP_WEIRD')).status === 'mystery');
check('real cache entries are still capped at 100',
  lookupKeys().filter((k) => k.indexOf('DU_LOOKUP_fill') === 0 || k === 'DU_LOOKUP_probe3').length === 100);

// --- Fallback email filter: placeholders ---

check('fallback skips a placeholder address and takes the real one',
  h.extractFallbackEmail_('Write to info@example.com or help@acme.test') === 'help@acme.test');
check('fallback skips example.org and domain.com',
  h.extractFallbackEmail_('info@example.org, support@domain.com, help@acme.test') === 'help@acme.test');
check('fallback skips email.com and a subdomain of example.com',
  h.extractFallbackEmail_('a@email.com, b@mail.example.com, help@acme.test') === 'help@acme.test');
check('fallback returns empty when only placeholders are present',
  h.extractFallbackEmail_('info@example.com') === '');
check('fallback returns empty when no address is present',
  h.extractFallbackEmail_('No email is published for this company.') === '');

// --- Fallback email filter: the user's own email ---

global.Session = { getEffectiveUser: () => ({ getEmail: () => 'alex.morgan@mail.test' }) };
check('getUserEmail_ reads the effective user',
  h.getUserEmail_() === 'alex.morgan@mail.test');
check('fallback skips the user\'s own email and takes the real one',
  h.extractFallbackEmail_('Write to alex.morgan@mail.test or help@acme.test') === 'help@acme.test');
check('fallback returns empty when only the user\'s own email is present',
  h.extractFallbackEmail_('Write to alex.morgan@mail.test') === '');
delete global.Session;
check('getUserEmail_ is empty with no Session', h.getUserEmail_() === '');
check('fallback works with no Session (no own-email filtering)',
  h.extractFallbackEmail_('Write to help@acme.test') === 'help@acme.test');

// --- Fallback filter end to end, through the first pass ---

stubs.geminiReply = () => 'Email us at info@example.com for help.';
stubs.geminiGroundingUrls = [];
let cand = h.findCompanyEmailViaGemini_('test-key', 'Acme', '');
check('first pass drops a placeholder fallback address',
  cand.email === '' && cand.sourceUrl === '');
stubs.geminiReply = () => 'Email us at help@acme.test for help.';
cand = h.findCompanyEmailViaGemini_('test-key', 'Acme', '');
check('first pass keeps a real fallback address',
  cand.email === 'help@acme.test');
global.Session = { getEffectiveUser: () => ({ getEmail: () => 'alex.morgan@mail.test' }) };
stubs.geminiReply = () => 'Write to alex.morgan@mail.test or help@acme.test.';
cand = h.findCompanyEmailViaGemini_('test-key', 'Acme', '');
check('first pass skips the user\'s own email in the fallback',
  cand.email === 'help@acme.test');
delete global.Session;

// --- Nested same-type tags in extractReturnAddress_ ---

check('nested same-type divs return the whole return address',
  h.extractReturnAddress_(
    '<div class="return-address"><div>123 Main St</div><div>Springfield, IL 62701</div></div>',
    ''
  ) === '123 Main St Springfield, IL 62701');
check('a nested span inside the div does not truncate it',
  h.extractReturnAddress_(
    '<div class="return-address"><span>Acme Corp</span><span>123 Main St, Springfield, IL 62701</span></div>',
    ''
  ) === 'Acme Corp 123 Main St, Springfield, IL 62701');
check('a plain return-address div still works',
  h.extractReturnAddress_(
    '<div class="return-address">123 Main St, Springfield, IL 62701</div>',
    ''
  ) === '123 Main St, Springfield, IL 62701');
check('a nested div inside a span container does not truncate it',
  h.extractReturnAddress_(
    '<span class="return-address"><div>123 Main St</div><div>Springfield, IL 62701</div></span>',
    ''
  ) === '123 Main St Springfield, IL 62701');

// --- Non-USPS "Your Daily Digest" rejection ---

check('non-USPS Your Daily Digest is rejected',
  h.isInformedDeliveryDigest_('newsletter@example.com', 'Your Daily Digest') === false);
check('official From domain still matches',
  h.isInformedDeliveryDigest_('email.informeddelivery.usps.com', 'Your Daily Digest') === true);
check('official From domain matches regardless of subject',
  h.isInformedDeliveryDigest_('USPS Informed Delivery <email.informeddelivery.usps.com>', 'Something else') === true);
check('USPS From with the digest subject matches',
  h.isInformedDeliveryDigest_('USPS Informed Delivery <digest@usps.com>', 'Your Daily Digest') === true);
check('Informed Delivery From with the digest subject matches',
  h.isInformedDeliveryDigest_('Informed Delivery <digest@example.org>', 'Your Daily Digest') === true);
check('empty From with the digest subject is rejected',
  h.isInformedDeliveryDigest_('', 'Your Daily Digest') === false);
check('non-digest subject from a non-USPS sender is rejected',
  h.isInformedDeliveryDigest_('newsletter@example.com', 'Your Weekly Update') === false);

// --- HTTP 404 model-deprecation handling ---

const err404 = h.geminiHttpError_(404);
check('404 error names the retired model and the fix',
  err404.message.indexOf('404') !== -1 &&
  err404.message.indexOf('retired') !== -1 &&
  err404.message.indexOf('gemini-3.5-flash-lite') !== -1 &&
  err404.message.indexOf('LOOKUP_MODEL') !== -1);
check('other HTTP errors keep the generic message',
  h.geminiHttpError_(500).message === 'Gemini API returned HTTP 500');
check('429 keeps the generic message',
  h.geminiHttpError_(429).message === 'Gemini API returned HTTP 429');

setupKeyAndProfile();
clearLookupCache();
stubs.geminiReply = () => { throw h.geminiHttpError_(404); };
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('a 404 from Gemini surfaces as an error with the retired-model message',
  r.status === 'error' && r.message.indexOf('404') !== -1 && r.message.indexOf('retired') !== -1);
const errCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
const errText = h.allText(errCard);
check('the card shows the retired-model message',
  errText.indexOf('retired') !== -1 && errText.indexOf('LOOKUP_MODEL') !== -1);
check('a failed lookup is never cached', h.getLookupCache_('acme') === null);

// --- Trailing punctuation and the http upgrade flag ---

check('trailing period is stripped from an extracted URL',
  h.usableLookupUrl_('https://acme.com/contact.', []) === 'https://acme.com/contact');
check('trailing comma, semicolon and paren are stripped',
  h.usableLookupUrl_('https://acme.com/contact,', []) === 'https://acme.com/contact' &&
  h.usableLookupUrl_('https://acme.com/contact;', []) === 'https://acme.com/contact' &&
  h.usableLookupUrl_('https://acme.com/contact)', []) === 'https://acme.com/contact');
check('an http link is upgraded to https',
  h.usableLookupUrl_('http://acme.com/contact', []) === 'https://acme.com/contact');
const upgradeState = { upgraded: false };
h.usableLookupUrl_('http://acme.com/contact', [], upgradeState);
check('the upgrade is recorded on the state object', upgradeState.upgraded === true);
const noUpgradeState = { upgraded: false };
h.usableLookupUrl_('https://acme.com/contact', [], noUpgradeState);
check('an https link does not set the upgrade flag', noUpgradeState.upgraded === false);

clearLookupCache();
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'http://acme.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = [];
r = h.lookupCompanyEmail_('Acme', '');
check('an http source link is upgraded and the result carries the flag',
  r.status === 'found' && r.sourceUrl === 'https://acme.com/contact' && r.upgraded === true);
const upCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
check('the card shows the upgrade note',
  h.allText(upCard).indexOf('upgraded to https://') !== -1);
check('the upgraded flag survives the cache',
  h.getLookupCache_('acme') !== null && h.getLookupCache_('acme').upgraded === true);

clearLookupCache();
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
const noUpCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
check('no upgrade note when the link was already https',
  h.allText(noUpCard).indexOf('upgraded to https://') === -1);

finish('lookup hardening');
