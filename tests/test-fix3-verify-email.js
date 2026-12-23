// Fix 3 — verifyEmailOnPage_ accepts any email whose domain matches the
// page, even if the site has nothing to do with the sender.
//
// help@random-blog.com on random-blog.com used to pass for "Acme". Now
// the page must belong to the sender, uncertain results are labeled
// unverified, and saved lookups are re-checked against their source page
// before being shown again.
//
// Run with: node tests/test-fix3-verify-email.js
const h = require('./harness');
const { check, finish, stubs } = h;

function setPage(url, code, text) {
  stubs.urlPages.set(url, { code, text });
}
const ACME_PAGE = '<html><head><title>Acme Contact</title></head><body>Acme Corp — email us at help@acme.com for support.</body></html>';
const BLOG_PAGE = '<html><head><title>Random Blog</title></head><body>Contact the blog at help@random-blog.com.</body></html>';
const BLOG_ABOUT_ACME = '<html><head><title>Acme review</title></head><body>We reviewed Acme products. Contact us at help@random-blog.com.</body></html>';
const GIANT_PAGE = '<html><body>Giant Food Stores privacy center. Write to info@giantfoodstores.com.</body></html>';
const REMOVED_PAGE = '<html><body>Acme Corp — our contact page has moved.</body></html>';

setPage('https://acme.com/contact', 200, ACME_PAGE);
setPage('https://random-blog.com/contact', 200, BLOG_PAGE);
setPage('https://random-blog.com/post-about-acme', 200, BLOG_ABOUT_ACME);
setPage('https://giantfoodstores.com/privacy-center', 200, GIANT_PAGE);
setPage('https://acme.com/removed', 200, REMOVED_PAGE);
setPage('https://acme.com/old', 404, '');
setPage('https://support.acme.com/help', 200, ACME_PAGE);

// The review's example: the email is on the page, but the page is not Acme's.
check('help@random-blog.com for Acme is unverified, not verified',
  h.verifyEmailOnPage_('help@random-blog.com', 'https://random-blog.com/contact', 'Acme') === 'unverified');
// A page that merely mentions Acme still does not belong to Acme.
check('help@random-blog.com on a page reviewing Acme is unverified',
  h.verifyEmailOnPage_('help@random-blog.com', 'https://random-blog.com/post-about-acme', 'Acme') === 'unverified');
// Genuine company pages still verify.
check('help@acme.com on acme.com verifies',
  h.verifyEmailOnPage_('help@acme.com', 'https://acme.com/contact', 'Acme') === 'verified');
check('help@acme.com on support.acme.com verifies',
  h.verifyEmailOnPage_('help@acme.com', 'https://support.acme.com/help', 'Acme') === 'verified');
check('info@giantfoodstores.com on giantfoodstores.com verifies',
  h.verifyEmailOnPage_('info@giantfoodstores.com', 'https://giantfoodstores.com/privacy-center', 'Giant Food Stores') === 'verified');
// Email not on the page, or page gone, is not_found.
check('email removed from the page is not_found',
  h.verifyEmailOnPage_('help@acme.com', 'https://acme.com/removed', 'Acme') === 'not_found');
check('missing page is not_found',
  h.verifyEmailOnPage_('help@acme.com', 'https://acme.com/old', 'Acme') === 'not_found');
check('malformed email is not_found',
  h.verifyEmailOnPage_('not-an-email', 'https://acme.com/contact', 'Acme') === 'not_found');

// Cached results are re-checked before being shown again.
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
function seedCache(email, sourceUrl) {
  stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify({
    status: 'found', email, sourceUrl, pageUrl: '', message: '', cached: false, savedAt: Date.now(),
  }));
}
stubs.geminiReply = null;
stubs.geminiCalls = 0;

seedCache('help@acme.com', 'https://acme.com/contact');
let r = h.lookupCompanyEmail_('Acme', '');
check('cached lookup still verified returns found from cache',
  r.status === 'found' && r.cached === true && r.email === 'help@acme.com');
check('verified cache hit makes no Gemini call', stubs.geminiCalls === 0);

// The email is gone from its source page: the stale entry is dropped and
// a fresh lookup runs (Gemini stub returns nothing here).
setPage('https://acme.com/contact', 200, REMOVED_PAGE);
r = h.lookupCompanyEmail_('Acme', '');
check('stale cached lookup falls through to a fresh lookup', r.status === 'not_found');
check('fresh lookup ran after the stale cache was dropped', stubs.geminiCalls === 1);
check('stale cache entry was deleted', h.getLookupCache_('acme') === null);

// A cached result whose page no longer belongs to the sender is
// unverified, not found.
seedCache('help@random-blog.com', 'https://random-blog.com/contact');
r = h.lookupCompanyEmail_('Acme', '');
check('cached lookup on an unrelated page returns unverified',
  r.status === 'unverified' && r.email === 'help@random-blog.com' && r.cached === true);

// A fresh Gemini candidate on an unrelated page is unverified and not cached.
stubs.urlPages.delete('https://acme.com/contact');
setPage('https://acme.com/contact', 200, ACME_PAGE);
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@random-blog.com', sourceUrl: 'https://random-blog.com/contact', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
check('fresh candidate on an unrelated page returns unverified', r.status === 'unverified');
check('unverified result is not cached as found', h.getLookupCache_('acme') === null);

// A fresh Gemini candidate on the company's own page verifies and caches.
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
check('fresh candidate on the company page returns found', r.status === 'found' && r.email === 'help@acme.com');
check('verified fresh result is cached', h.getLookupCache_('acme') !== null);

// Expired cache entries are ignored.
const old = JSON.parse(stubs.userProps.getProperty('DU_LOOKUP_acme'));
old.savedAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify(old));
check('31-day-old cache entry is treated as expired', h.getLookupCache_('acme') === null);
// Entries from before expiry tracking (no savedAt) are treated as expired.
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify({ status: 'found', email: 'help@acme.com', sourceUrl: 'https://acme.com/contact' }));
check('cache entry without a timestamp is treated as expired', h.getLookupCache_('acme') === null);

// The unverified card labels the result and still lets the user decide.
// (Clear the cache first: the previous fresh lookup cached the Acme
// result, and a cache hit would short-circuit the Gemini stub below.)
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@random-blog.com', sourceUrl: 'https://random-blog.com/contact', optOutPageUrl: '' };
const unverifiedCard2 = h.handleFindCompanyEmailClick({ parameters: { senderName: 'Acme', returnAddress: '', messageId: 'm1' } });
const pushed2 = unverifiedCard2.navigation.pushed;
const pushedText = h.allText(pushed2);
check('unverified card section is labeled not verified',
  pushed2.sections.some((s) => s.header === 'Not verified — check this is right'));
check('unverified card names the email', pushedText.indexOf('help@random-blog.com') !== -1);
check('unverified card explains the page could not be tied to the sender',
  pushedText.indexOf('could not confirm the page belongs to Acme') !== -1);
check('unverified card still offers Use This Email Anyway',
  !!h.findButton(pushed2, 'handleCreateOptOutDraft'));
check('unverified card offers Go Back', pushedText.indexOf('Not Right') !== -1);

finish('fix 3 (verify email)');
