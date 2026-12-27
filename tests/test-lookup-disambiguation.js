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
stubs.userProps.deleteProperty('DU_LOOKUP_saber');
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
stubs.geminiGroundingUrls = [];

finish('lookup disambiguates same-name companies by return address');
