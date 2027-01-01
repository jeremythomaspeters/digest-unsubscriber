// Same-name disambiguation: the lookup must use the return address to
// tell companies apart, the way Google's Web Guide and AI Overview do.
//
// The Saber case (Oct 3, 2026 digest): the envelope was a Saber
// Healthcare Group data-breach return-mail notice, return address PO
// Box 6508, Carol Stream, IL 60197. The lookup searched the bare name
// "Saber" and returned info@thesabercompany.com — a different company
// (The Saber Company, Netherlands) — instead of Saber Healthcare
// Group, saberhealth.com, contact@saberhealth.com. Google's Web Guide
// got it right because it searched the name together with the return
// address, which is the shared return address for those breach
// notices. Both lookup passes now search the name together with the
// mailing address, identify the company's official website first, and
// never return an email from a different company that shares the name.
//
// Run with: node tests/test-lookup-disambiguation.js
const h = require('./harness');
const { check, finish, stubs } = h;

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
stubs.userProps.deleteProperty('DU_LOOKUP_' + h.lookupCacheKey_('Saber', 'PO Box 6508, Carol Stream, IL 60197'));
stubs.geminiReply = (prompt) => {
  if (prompt.indexOf('Find the general contact email') !== -1) {
    return { email: 'contact@saberhealth.com', sourceUrl: 'https://www.saberhealth.com/contact' };
  }
  return null;
};
stubs.geminiGroundingUrls = ['https://www.saberhealth.com/contact'];
stubs.geminiCalls = 0;
stubs.urlFetchOptions.length = 0;

const r = h.lookupCompanyEmail_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
check('Saber lookup finds the right company\'s email',
  r.status === 'found' && r.email === 'contact@saberhealth.com' &&
  r.sourceUrl === 'https://www.saberhealth.com/contact');
check('both passes ran', stubs.geminiCalls === 2);

const prompts = stubs.urlFetchOptions
  .map((o) => JSON.parse(o.payload).contents[0].parts[0].text);
const firstPass = prompts.filter((p) => p.indexOf('Find a published email address') !== -1)[0];
const secondPass = prompts.filter((p) => p.indexOf('Find the general contact email') !== -1)[0];
check('both passes sent a prompt', !!firstPass && !!secondPass);
check('first-pass prompt includes the return address',
  firstPass.indexOf('PO Box 6508, Carol Stream, IL 60197') !== -1);
check('first-pass prompt uses the mailing address to tell same-name companies apart',
  firstPass.indexOf('Use the mailing address to tell them apart') !== -1 &&
  firstPass.indexOf('search for the company name together with the mailing address') !== -1 &&
  firstPass.indexOf('whose mail uses that return address') !== -1);
check('first-pass prompt identifies the official website before the email',
  firstPass.indexOf('its official website') !== -1 &&
  firstPass.indexOf('"website"') !== -1);
check('first-pass prompt never returns a different same-name company\'s email',
  firstPass.indexOf('Never return an email from a different company that happens to share the name') !== -1);
check('first-pass prompt still never invents an address',
  firstPass.indexOf('never invent an address') !== -1);
check('second-pass prompt includes the return address',
  secondPass.indexOf('PO Box 6508, Carol Stream, IL 60197') !== -1);
check('second-pass prompt uses the mailing address to tell same-name companies apart',
  secondPass.indexOf('Use the mailing address to tell them apart') !== -1 &&
  secondPass.indexOf('search for the company name together with the mailing address') !== -1);
check('second-pass prompt identifies the official website before the email',
  secondPass.indexOf('its official website') !== -1 &&
  secondPass.indexOf('"website"') !== -1);
check('second-pass prompt never returns a different same-name company\'s email',
  secondPass.indexOf('Never return an email from a different company that happens to share the name') !== -1);
check('second-pass prompt still asks for the general contact email on the contact, terms, and about pages',
  secondPass.indexOf('contact page, terms page, and about page') !== -1 &&
  secondPass.indexOf('contact sheet') !== -1);

// No return address on file: the prompts still carry the
// never-wrong-company rule, and no "undefined" leaks into them.
stubs.userProps.deleteProperty('DU_LOOKUP_acme');
stubs.geminiReply = { email: 'help@acme.com', sourceUrl: 'https://acme.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = ['https://acme.com/contact'];
stubs.geminiCalls = 0;
stubs.urlFetchOptions.length = 0;
const r2 = h.lookupCompanyEmail_('Acme', '');
check('no-address lookup still finds the email', r2.status === 'found' && r2.email === 'help@acme.com');
const noAddressPrompt = JSON.parse(stubs.urlFetchOptions[0].payload).contents[0].parts[0].text;
check('no-address prompt still forbids a different same-name company\'s email',
  noAddressPrompt.indexOf('Never return an email from a different company that happens to share the name') !== -1);
check('no-address prompt has no undefined leak',
  noAddressPrompt.indexOf('undefined') === -1);
// Same sender name with a different return address must not reuse the
// cached Saber Healthcare Group result.
const saberUsKey = h.lookupCacheKey_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
const saberNlKey = h.lookupCacheKey_('Saber', '1012 JS Amsterdam, Netherlands');
check('cache key separates same-name companies with different addresses',
  saberUsKey !== saberNlKey &&
  saberUsKey !== h.lookupCacheKey_('Saber', ''));
check('P.O. Box and ZIP+4 normalize to the same cache key',
  h.lookupCacheKey_('Capital One', 'P.O. Box 85149, Richmond, VA 23295-0001') ===
  h.lookupCacheKey_('Capital One', 'PO Box 85149, Richmond, VA 23295'));
stubs.userProps.deleteProperty('DU_LOOKUP_' + saberNlKey);
stubs.geminiReply = { email: 'info@thesabercompany.com', sourceUrl: 'https://thesabercompany.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = ['https://thesabercompany.com/contact'];
stubs.geminiCalls = 0;
const rNl = h.lookupCompanyEmail_('Saber', '1012 JS Amsterdam, Netherlands');
check('different address triggers a fresh lookup instead of colliding in cache',
  stubs.geminiCalls === 1 && rNl.email === 'info@thesabercompany.com' && rNl.cached === false);

// Real Gemini Search grounding redirect URIs: ch.web.uri is a Google
// redirect URL and ch.web.title holds the domain. Matching the URL's
// hostname against that domain keeps real citations and still drops
// hallucinated/unrelated hosts.
const saberRedirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ_SABER';
stubs.userProps.deleteProperty('DU_LOOKUP_' + saberUsKey);
stubs.geminiReply = { email: 'contact@saberhealth.com', sourceUrl: 'https://www.saberhealth.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = [{ uri: saberRedirect, title: 'saberhealth.com' }];
stubs.geminiCalls = 0;
const rRedirectOk = h.lookupCompanyEmail_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
check('grounding redirect chunk with matching domain title keeps the source URL',
  rRedirectOk.status === 'found' && rRedirectOk.sourceUrl === 'https://www.saberhealth.com/contact');

stubs.userProps.deleteProperty('DU_LOOKUP_' + saberUsKey);
stubs.geminiReply = { email: 'info@thesabercompany.com', sourceUrl: 'https://thesabercompany.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = [{ uri: saberRedirect, title: 'saberhealth.com' }];
stubs.geminiCalls = 0;
const rRedirectBad = h.lookupCompanyEmail_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
check('grounding redirect chunk rejects a URL from a different host',
  rRedirectBad.status === 'not_found');

stubs.userProps.deleteProperty('DU_LOOKUP_' + saberUsKey);
stubs.geminiReply = { email: 'contact@saberhealth.com', sourceUrl: 'https://www.saberhealth.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = [{ uri: saberRedirect, title: 'Saber Healthcare Contact Page' }];
const rRedirectFallback = h.lookupCompanyEmail_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
check('grounding redirect chunk with non-domain title falls back to cited redirect URI',
  rRedirectFallback.status === 'found' && rRedirectFallback.sourceUrl === saberRedirect);

// JSON/email sanitization and thought-part filtering.
check('cleanLookupEmail_ rejects literal null, none, non-emails, and placeholders',
  h.cleanLookupEmail_('null') === '' &&
  h.cleanLookupEmail_('None published') === '' &&
  h.cleanLookupEmail_('N/A') === '' &&
  h.cleanLookupEmail_('info@example.com') === '' &&
  h.cleanLookupEmail_('mailto:contact@saberhealth.com.') === 'contact@saberhealth.com');
check('parseLookupJson_ handles fenced JSON and literal "null" strings',
  (() => {
    const p = h.parseLookupJson_('Here is the result:\n```json\n{"email": "null", "sourceUrl": "null", "optOutPageUrl": "https://saberhealth.com/opt-out"}\n```');
    return !!p && p.email === '' && p.sourceUrl === '' && p.optOutPageUrl === 'https://saberhealth.com/opt-out';
  })());
check('parseLookupJson_ handles stray braces in surrounding prose',
  (() => {
    const p = h.parseLookupJson_('Note {see site} then {"email": "contact@saberhealth.com", "sourceUrl": "https://saberhealth.com/contact"}');
    return !!p && p.email === 'contact@saberhealth.com' && p.sourceUrl === 'https://saberhealth.com/contact';
  })());
check('parseGeminiLookupResponse_ ignores thought parts',
  (() => {
    const res = h.parseGeminiLookupResponse_({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: 'Maybe info@thesabercompany.com? {"email": "bad@wrong.test"}' },
            { text: '{"email": "contact@saberhealth.com", "sourceUrl": "https://www.saberhealth.com/contact"}' },
          ],
        },
        groundingMetadata: { groundingChunks: [{ web: { uri: saberRedirect, title: 'saberhealth.com' } }] },
      }],
    });
    return res.email === 'contact@saberhealth.com' && res.sourceUrl === 'https://www.saberhealth.com/contact';
  })());

// Cached entry with an invalid email falls through to a fresh lookup.
stubs.userProps.setProperty('DU_LOOKUP_' + saberUsKey, JSON.stringify({
  status: 'found', email: 'null', sourceUrl: 'https://www.saberhealth.com/contact',
  pageUrl: '', message: '', cached: false, savedAt: Date.now(),
}));
stubs.geminiReply = { email: 'contact@saberhealth.com', sourceUrl: 'https://www.saberhealth.com/contact', optOutPageUrl: '' };
stubs.geminiGroundingUrls = ['https://www.saberhealth.com/contact'];
stubs.geminiCalls = 0;
const rBadCache = h.lookupCompanyEmail_('Saber', 'PO Box 6508, Carol Stream, IL 60197');
check('invalid cached email falls through to a fresh lookup',
  rBadCache.status === 'found' && rBadCache.email === 'contact@saberhealth.com' && stubs.geminiCalls === 1);

// Blank sender name returns not_found without calling Gemini.
stubs.geminiCalls = 0;
const rBlank = h.lookupCompanyEmail_('   ', 'PO Box 6508, Carol Stream, IL 60197');
check('blank sender name skips Gemini call',
  rBlank.status === 'not_found' && stubs.geminiCalls === 0);

stubs.geminiGroundingUrls = [];

finish('lookup disambiguates same-name companies by return address');
