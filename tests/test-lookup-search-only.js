// Option B — the email lookup never fetches company pages.
//
// The lookup is search-only: Gemini with Google Search grounding finds
// a candidate email, its source page, and an opt-out page. The add-on
// never fetches those pages (a versioned deployment can only fetch
// allowlisted URLs, and no allowlist can cover every company's site),
// so every looked-up email is labeled "Found by search, not checked"
// and never "verified". The source and opt-out pages are buttons — the
// manifest's openLinkUrlPrefixes is just the match-all wildcard "*",
// so any company's page opens. A page is only shown when it is a
// well-formed https address the search actually cited. The opt-out card
// tells the user to check the address on the company's site before
// using it. The lookup runs when the opt-out card opens — there is no
// button for it anymore, and the results land on the card itself.
// A saved lookup is shown again with the same label — an old cached
// result written when the add-on still fetched pages is never treated
// as a verification. Dec 25, 2026: the prompt now accepts the best
// published general contact email when the company publishes no
// opt-out email, so the card can offer a draft — automation over
// exactness, still labeled not checked.
//
// Run with: node tests/test-lookup-search-only.js
const h = require('./harness');
const { check, finish, stubs } = h;

const WARNING = "Check this address on the company's site first. The draft includes your name and home address.";

check('verifyEmailOnPage_ no longer exists', !('verifyEmailOnPage_' in h));
check('checkPageExists_ no longer exists', !('checkPageExists_' in h));

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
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
  stubs.urlFetchCalls[0].indexOf('/v1beta/models/') !== -1);
const promptSent = JSON.parse(stubs.urlFetchOptions[0].payload).contents[0].parts[0].text;
check('lookup prompt accepts a general contact email when no opt-out email is published',
  promptSent.indexOf('best published general contact email') !== -1 &&
  promptSent.indexOf('broker/employer') !== -1);
check('lookup prompt rejects an email-preferences page as the opt-out page',
  promptSent.indexOf('managing email preferences') !== -1 &&
  promptSent.indexOf('set optOutPageUrl to null') !== -1);
check('fresh lookup makes no fetch to the source or opt-out page',
  stubs.urlFetchCalls.every((u) => new URL(u).hostname !== 'acme.com'));
check('fresh found result is cached', h.getLookupCache_('acme') !== null &&
  h.getLookupCache_('acme').pageUrl === 'https://acme.com/opt-out');

const foundCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
const foundText = foundCard.sections.map((s) => s.header || '').join('\n') + '\n' + h.allText(foundCard);
check('found section is headed "Found by search, not checked"',
  foundCard.sections.some((s) => s.header === 'Found by search, not checked'));
check('found section names the email', foundText.indexOf('help@acme') !== -1);
check('found section links the source page as a button',
  !!h.allWidgets(foundCard).find((w) => w.text === 'Open Source Page' && w.openLink && w.openLink.url === 'https://acme.com/contact'));
check('found section links the opt-out page as a button',
  !!h.allWidgets(foundCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://acme.com/opt-out'));
check('found section shows no page address as plain text',
  foundText.indexOf('/contact') === -1 && foundText.indexOf('/opt-out') === -1);
check('found section has no link markup', foundText.indexOf('<a href') === -1);
check('found section warns before the draft button',
  foundText.indexOf(WARNING) !== -1 && foundText.indexOf(WARNING) < foundText.indexOf('Use This Email'));
check('found section offers Use This Email, with no Go Back button',
  !!h.findButton(foundCard, 'handleCreateOptOutDraft') && foundText.indexOf('Not Right') === -1);
check('opt-out card opens the source and opt-out pages as links',
  h.allWidgets(foundCard).filter((w) => w.openLink).length === 2);
check('found section never says verified',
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
const cachedCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
const cachedText = cachedCard.sections.map((s) => s.header || '').join('\n') + '\n' + h.allText(cachedCard);
check('cached legacy result is shown as not checked, never verified',
  cachedText.indexOf('Found by search, not checked') !== -1 &&
  cachedText.toLowerCase().indexOf('verif') === -1);

// Expired cache entries are ignored and a fresh lookup runs.
const old = JSON.parse(stubs.userProps.getProperty('DU_LOOKUP_acme'));
old.savedAt = Date.now() - 8 * 24 * 60 * 60 * 1000;
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify(old));
check('8-day-old cache entry is treated as expired', h.getLookupCache_('acme') === null);
// A recent entry is still used — the cache only refreshes itself
// automatically once a week, so repeat mailpieces do not re-query.
const recent = JSON.parse(stubs.userProps.getProperty('DU_LOOKUP_acme'));
recent.savedAt = Date.now() - 6 * 24 * 60 * 60 * 1000;
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify(recent));
check('6-day-old cache entry is still used', h.getLookupCache_('acme') !== null);
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.userProps.setProperty('DU_LOOKUP_acme', JSON.stringify(old));
stubs.geminiReply = {
  email: 'help@acme.com',
  sourceUrl: 'https://acme.com/contact',
  optOutPageUrl: 'https://acme.com/opt-out',
};
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('expired cache falls through to a fresh lookup', r.status === 'found' && stubs.geminiCalls === 1);

// Page-only: no email published, only an opt-out page. It is never
// fetched — it is shown as a button.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: '', sourceUrl: '', optOutPageUrl: 'https://acme.com/opt-out' };
stubs.urlFetchCalls.length = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('page-only candidate returns page_only', r.status === 'page_only' && r.pageUrl === 'https://acme.com/opt-out');
check('page-only lookup makes no fetch to the page',
  stubs.urlFetchCalls.every((u) => new URL(u).hostname !== 'acme.com'));
const pageCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
const pageText = h.allText(pageCard);
check('page-only section links the opt-out page as a button',
  !!h.allWidgets(pageCard).find((w) => w.text === 'Open Opt-Out Page' && w.openLink && w.openLink.url === 'https://acme.com/opt-out'));
check('page-only section shows no page address as plain text',
  pageText.indexOf('/opt-out') === -1);
check('page-only section has no link markup',
  pageText.indexOf('<a href') === -1);
check('page-only section has no Open Official Opt-Out Form button',
  !h.allWidgets(pageCard).some((w) => (w.text || '').indexOf('Open Official Opt-Out Form') !== -1));

// An email with no source page to check is not offered.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: '', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
check('email with no source page is not offered', r.status === 'not_found');

// No key, no lookup. (The previous not_found is cached now, so clear
// it first — the point here is the missing key, not the cache.)
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
r = h.lookupCompanyEmail_('Acme', '');
check('no key returns no_key', r.status === 'no_key');

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// A malformed page address is dropped, not shown as a button or as text.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: 'not-a-url' };
stubs.geminiGroundingUrls = [];
r = h.lookupCompanyEmail_('Acme', '');
check('malformed opt-out page is dropped', r.status === 'found' && r.pageUrl === '');
const badPageCard = h.buildSenderOptOutCard_({ senderName: 'Acme', hasExplicitSender: 'true', returnAddress: '', isRealScan: 'false', messageId: 'm1' });
check('malformed opt-out page shows no button and no text',
  !h.allWidgets(badPageCard).some((w) => w.text === 'Open Opt-Out Page') &&
  h.allText(badPageCard).indexOf('not-a-url') === -1);

// A page Google Search did not cite is dropped; one it did cite is kept.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: 'https://acme.com/opt-out' };
stubs.geminiGroundingUrls = ['https://acme.com/contact'];
r = h.lookupCompanyEmail_('Acme', '');
check('uncited opt-out page is dropped', r.status === 'found' && r.pageUrl === '');
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiGroundingUrls = ['https://acme.com/contact', 'https://acme.com/opt-out'];
r = h.lookupCompanyEmail_('Acme', '');
check('cited opt-out page is kept', r.status === 'found' && r.pageUrl === 'https://acme.com/opt-out');
stubs.geminiGroundingUrls = [];

// An email whose source page is not a usable link is not offered.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'garbage', optOutPageUrl: '' };
r = h.lookupCompanyEmail_('Acme', '');
check('email with an unusable source page is not offered', r.status === 'not_found');

// Second pass: the first pass asks about stopping physical mail, so its
// search looks at opt-out pages — and can miss a plain published
// contact email. The library's questions@wvpl.org lives on its terms
// page, not an opt-out page. When the first pass finds nothing at all,
// a second, differently framed search asks only for the general contact
// email (contact, terms, and about pages).
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Wissahickon Valley Public Library', '650 Skippack Pike, Blue Bell, PA 19422'));
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) {
    return { email: 'questions@wvpl.org', sourceUrl: 'https://www.wvpl.org/about-us/terms' };
  }
  return null;
};
stubs.geminiGroundingUrls = ['https://www.wvpl.org/about-us/terms'];
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Wissahickon Valley Public Library', '650 Skippack Pike, Blue Bell, PA 19422');
check('second pass finds the general contact email the first pass missed',
  r.status === 'found' && r.email === 'questions@wvpl.org' &&
  r.sourceUrl === 'https://www.wvpl.org/about-us/terms');
check('second pass runs when the first pass found no email', stubs.geminiCalls === 2);
check('second-pass found result is cached',
  h.getLookupCache_(h.lookupCacheKey_('Wissahickon Valley Public Library', '650 Skippack Pike, Blue Bell, PA 19422')) !== null);
const secondPassPrompts = stubs.urlFetchOptions
  .map((o) => JSON.parse(o.payload).contents[0].parts[0].text);
check('second-pass prompt asks for the general contact email, not an opt-out',
  secondPassPrompts.some((p) => p.indexOf('Find the general contact email') !== -1 &&
    p.indexOf("contact page, terms page, and about page") !== -1) &&
  secondPassPrompts.filter((p) => p.indexOf('Find the general contact email') !== -1)
    .every((p) => p.indexOf('stopping its physical mail') === -1));
check('second-pass prompt also tells Gemini to check broker/employer contact sheets',
  secondPassPrompts.filter((p) => p.indexOf('Find the general contact email') !== -1)
    .every((p) => p.indexOf('contact sheet') !== -1 && p.indexOf('PDF') !== -1));
check('second pass uses Search grounding',
  JSON.parse(stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1].payload).tools !== undefined);
const wvplCard = h.buildSenderOptOutCard_({ senderName: 'Wissahickon Valley Public Library', hasExplicitSender: 'true', returnAddress: '650 Skippack Pike, Blue Bell, PA 19422', isRealScan: 'false', messageId: 'm1' });
check('second-pass found card offers the draft', !!h.findButton(wvplCard, 'handleCreateOptOutDraft'));
stubs.geminiGroundingUrls = [];

// Both passes find nothing: still not_found, after two searches.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Wissahickon Valley Public Library', '650 Skippack Pike, Blue Bell, PA 19422'));
stubs.geminiReply = () => null;
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Wissahickon Valley Public Library', '650 Skippack Pike, Blue Bell, PA 19422');
check('both passes empty returns not_found', r.status === 'not_found');
check('both passes empty made two Gemini calls', stubs.geminiCalls === 2);

// First pass finds the email: the second pass never runs.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('first pass found means no second pass', r.status === 'found' && stubs.geminiCalls === 1);

// A first-pass opt-out page no longer ends the email search: Capital One
// returned its manage-email-preferences page and the lookup never even
// tried to find an email. The second pass runs on page-only too.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) {
    return { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact' };
  }
  return { email: '', sourceUrl: '', optOutPageUrl: 'https://acme.com/opt-out' };
};
stubs.geminiGroundingUrls = ['https://acme.com/contact', 'https://acme.com/opt-out'];
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('page-only first pass still runs the second pass',
  r.status === 'found' && r.email === 'help@acme.com' && stubs.geminiCalls === 2);
check('page-only second-pass find keeps the first-pass opt-out page',
  r.status === 'found' && r.pageUrl === 'https://acme.com/opt-out');
stubs.geminiGroundingUrls = [];

// Page-only first pass with an empty second pass stays page-only.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) return null;
  return { email: '', sourceUrl: '', optOutPageUrl: 'https://acme.com/opt-out' };
};
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Acme', '');
check('page-only with an empty second pass stays page_only',
  r.status === 'page_only' && r.pageUrl === 'https://acme.com/opt-out' && stubs.geminiCalls === 2);

// Second pass accepts a reputable third-party page when the company's
// own site publishes no email at all: Capital One publishes no email
// on capitalone.com — its complaints@capitalone.com lives on BBB's
// page. The second pass prefers the company's own site and only falls
// back to a third-party page when the company publishes none.
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001'));
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) {
    return { email: 'complaints@capitalone.com', sourceUrl: 'https://www.bbb.org/us/va/mclean/profile/credit-card-companies/capital-one' };
  }
  return { email: '', sourceUrl: '', optOutPageUrl: '' };
};
stubs.geminiGroundingUrls = ['https://www.bbb.org/us/va/mclean/profile/credit-card-companies/capital-one'];
stubs.geminiCalls = 0;
r = h.lookupCompanyEmail_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001');
check('second pass accepts a BBB-published email when the company site has none',
  r.status === 'found' && r.email === 'complaints@capitalone.com' &&
  r.sourceUrl === 'https://www.bbb.org/us/va/mclean/profile/credit-card-companies/capital-one');
const thirdPartyPrompts = stubs.urlFetchOptions
  .map((o) => JSON.parse(o.payload).contents[0].parts[0].text)
  .filter((p) => p.indexOf('Find the general contact email') !== -1);
check('second-pass prompt falls back to a reputable third-party page only when the company site has none',
  thirdPartyPrompts.every((p) => p.indexOf('publishes no email address on its own website') !== -1 &&
    p.indexOf('reputable third-party page') !== -1 &&
    p.indexOf('Better Business Bureau') !== -1));
stubs.geminiGroundingUrls = [];

finish('lookup is search-only (option B)');
