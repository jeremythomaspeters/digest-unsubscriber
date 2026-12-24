// Option B — the email lookup never fetches company pages.
//
// The lookup is search-only: Gemini with Google Search grounding finds
// a candidate email, its source page, and an opt-out page. The add-on
// never fetches those pages (a versioned deployment can only fetch
// allowlisted URLs, and no allowlist can cover every company's site),
// so every looked-up email is labeled "Found by search, not checked"
// and never "verified". The source and opt-out page addresses are shown
// as plain text to copy, not links or buttons, and the result card tells
// the user to check the address on the company's site before using it.
// A saved lookup is shown again with the same label — an old cached
// result written when the add-on still fetched pages is never treated
// as a verification.
//
// Run with: node tests/test-lookup-search-only.js
const h = require('./harness');
const { check, finish, stubs } = h;

const WARNING = "Check this address on the company's site first. The draft includes your name and home address.";

check('verifyEmailOnPage_ no longer exists', !('verifyEmailOnPage_' in h));
check('checkPageExists_ no longer exists', !('checkPageExists_' in h));

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = {
  email: 'help@acme.com',
  sourceUrl: 'https://acme.com/contact',
  optOutPageUrl: 'https://acme.com/opt-out',
};
stubs.geminiCalls = 0;
stubs.urlFetchCalls.length = 0;

let r = h.lookupCompanyEmail_('Acme', '');
check('fresh lookup returns found with email, source and opt-out page',
  r.status === 'found' && r.email === 'help@acme.com' &&
  r.sourceUrl === 'https://acme.com/contact' && r.pageUrl === 'https://acme.com/opt-out');
check('fresh lookup fetches nothing but the Gemini API',
  stubs.urlFetchCalls.length === 1 &&
  stubs.urlFetchCalls[0].indexOf('generativelanguage.googleapis.com') !== -1);
check('fresh lookup makes no fetch to the source or opt-out page',
  stubs.urlFetchCalls.every((u) => u.indexOf('acme.com') === -1));
check('fresh found result is cached', h.getLookupCache_('acme') !== null &&
  h.getLookupCache_('acme').pageUrl === 'https://acme.com/opt-out');

const foundCard = h.handleFindCompanyEmailClick({ parameters: { senderName: 'Acme', returnAddress: '', messageId: 'm1' } });
const foundPushed = foundCard.navigation.pushed;
const foundText = foundPushed.sections.map((s) => s.header || '').join('\n') + '\n' + h.allText(foundPushed);
check('found card is headed "Found by search, not checked"',
  foundPushed.sections.some((s) => s.header === 'Found by search, not checked'));
check('found card names the email', foundText.indexOf('help@acme.com') !== -1);
check('found card shows the source page address as plain text',
  foundText.indexOf('https://acme.com/contact') !== -1);
check('found card shows the opt-out page address as plain text',
  foundText.indexOf('https://acme.com/opt-out') !== -1);
check('found card has no link markup', foundText.indexOf('<a href') === -1);
check('found card warns before the draft button',
  foundText.indexOf(WARNING) !== -1 && foundText.indexOf(WARNING) < foundText.indexOf('Use This Email'));
check('found card offers Use This Email and Go Back',
  !!h.findButton(foundPushed, 'handleCreateOptOutDraft') && foundText.indexOf('Not Right') !== -1);
check('found card has no OpenLink widget at all',
  h.allWidgets(foundPushed).every((w) => !w.openLink));
check('found card never says verified',
  foundText.toLowerCase().indexOf('verif') === -1);

// A legacy cached result — written when the add-on still fetched the
// source page — is shown again, but only with the not-checked label.
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify({
  status: 'found', email: 'help@acme.com', sourceUrl: 'https://acme.com/contact',
  pageUrl: '', message: '', cached: false, savedAt: Date.now(),
}));
stubs.geminiReply = null;
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('legacy cached lookup returns found from cache',
  r.status === 'found' && r.cached === true && r.email === 'help@acme.com');
check('cached lookup makes no Gemini call', stubs.geminiCalls === 0);
const cachedCard = h.handleFindCompanyEmailClick({ parameters: { senderName: 'Acme', returnAddress: '', messageId: 'm1' } });
const cachedText = cachedCard.navigation.pushed.sections.map((s) => s.header || '').join('\n') + '\n' + h.allText(cachedCard.navigation.pushed);
check('cached legacy result is shown as not checked, never verified',
  cachedText.indexOf('Found by search, not checked') !== -1 &&
  cachedText.toLowerCase().indexOf('verif') === -1);

// Expired cache entries are ignored and a fresh lookup runs.
const old = JSON.parse(stubs.userProps.getProperty('DU_LOOKUP_acme'));
old.savedAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify(old));
check('31-day-old cache entry is treated as expired', h.getLookupCache_('acme') === null);
stubs.geminiReply = {
  email: 'help@acme.com',
  sourceUrl: 'https://acme.com/contact',
  optOutPageUrl: 'https://acme.com/opt-out',
};
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('expired cache falls through to a fresh lookup', r.status === 'found' && stubs.geminiCalls === 1);

// Page-only: no email published, only an opt-out page. It is shown as
// plain text to copy — never fetched, never a link or button.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://acme.com/opt-out' };
stubs.urlFetchCalls.length = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('page-only candidate returns page_only', r.status === 'page_only' && r.pageUrl === 'https://acme.com/opt-out');
check('page-only lookup makes no fetch to the page',
  stubs.urlFetchCalls.every((u) => u.indexOf('acme.com') === -1));
const pageCard = h.handleFindCompanyEmailClick({ parameters: { senderName: 'Acme', returnAddress: '', messageId: 'm1' } });
const pagePushed = pageCard.navigation.pushed;
const pageText = h.allText(pagePushed);
check('page-only card shows the page address as plain text',
  pageText.indexOf('https://acme.com/opt-out') !== -1);
check('page-only card has no link markup and no OpenLink widget',
  pageText.indexOf('<a href') === -1 && h.allWidgets(pagePushed).every((w) => !w.openLink));
check('page-only card has no Open Official Opt-Out Page button',
  !h.allWidgets(pagePushed).some((w) => (w.text || '').indexOf('Open Official Opt-Out Page') !== -1));

// An email with no source page to check is not offered.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: '', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
check('email with no source page is not offered', r.status === 'not_found');

// No key, no lookup.
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
r = h.lookupCompanyEmail_('Acme', '');
check('no key returns no_key', r.status === 'no_key');

finish('lookup is search-only (option B)');
