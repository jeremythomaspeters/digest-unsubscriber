// Fix 2, AI-only version — the sender name comes from Gemini reading
// the OCR text, not from a hardcoded alias list.
//
// There is no directory any more: no aliases, no ocrAliases, no
// per-company entries at all. Gemini identifies the company from the
// scan text at runtime, so "SAVE 20% today", "Giant savings inside",
// "Ana Lopez", and "Full Spectrum Lawn Care" cannot false-match
// anything — there is nothing to match against. Any company printed on
// an envelope can be named, including ones never seen before.
//
// Run with: node tests/test-fix2-ocr-aliases.js
const h = require('./harness');
const { check, finish, stubs } = h;

stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');
stubs.userProps.setProperty('DU_USER_NAME', 'Alex Taylor Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');

// Direct identification: Gemini names the company from the OCR text.
stubs.identifyReply = { companyName: 'Capital One' };
const identified = h.identifySenderViaGemini_('test-key', 'Capital One\nP.O. Box 85149\nRichmond, VA 23295-0001\nApply by 01/07/27');
check('Gemini identifies Capital One from the OCR text', identified.companyName === 'Capital One');

// The identification prompt is plain extraction — no Search grounding:
// the name is in the text supplied, not on the web.
const lastIdentify = stubs.urlFetchOptions[stubs.urlFetchOptions.length - 1];
const identifyPayload = JSON.parse(lastIdentify.payload);
check('identification prompt asks for the company as printed',
  identifyPayload.contents[0].parts[0].text.indexOf('Identify the company that sent this piece of physical mail') !== -1);
check('identification prompt never guesses', identifyPayload.contents[0].parts[0].text.indexOf('never guess') !== -1);
check('identification uses no Search grounding', !identifyPayload.tools);

// No company named: Gemini says so, and the name comes back empty.
stubs.identifyReply = null;
check('identification with no company named returns empty',
  h.identifySenderViaGemini_('test-key', 'SAVE 20% today\nNo sender here').companyName === '');
stubs.identifyReply = { companyName: null };
check('identification with a null company returns empty',
  h.identifySenderViaGemini_('test-key', 'First National Bank statement enclosed').companyName === '');

// No key: no Gemini call, empty name — the card asks the user instead.
stubs.userProps.deleteProperty('DU_LOOKUP_API_KEY');
stubs.geminiCalls = 0;
check('identification without a key returns empty',
  h.identifyOcrSender_('Capital One\nP.O. Box 85149') === '');
check('identification without a key makes no Gemini call', stubs.geminiCalls === 0);
stubs.userProps.setProperty('DU_LOOKUP_API_KEY', 'test-key');

// End to end: the OCR tap names the sender through Gemini.
stubs.identifyReply = (prompt) => {
  if (prompt.indexOf('United Healthcare') !== -1) return { companyName: 'UnitedHealthcare' };
  if (prompt.indexOf('Capital One') !== -1) return { companyName: 'Capital One' };
  if (prompt.indexOf('VALPAK') !== -1) return { companyName: 'Valpak' };
  return null;
};
stubs.ocrText = 'United Healthcare\nPO Box 1459\nMinneapolis, MN 55440-1459\nLearn more at uhcfeds.com/vision';
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '1030398488-036.jpg', copyBlob: () => ({}) },
  ],
};
const uhc = h.ocrScanByFilename_('msg-id-1', '1030398488-036.jpg', true);
check('OCR tap identifies UnitedHealthcare through Gemini', uhc.matchedSender === 'UnitedHealthcare');

// Junk text names no company: with no directory, nothing can
// false-match "SAVE 20% today" or "Full Spectrum Lawn Care".
stubs.ocrText = 'SAVE 20% today\nFull Spectrum Lawn Care';
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '999988887777-001.jpg', copyBlob: () => ({}) },
  ],
};
const junk = h.ocrScanByFilename_('msg-id-2', '999988887777-001.jpg', true);
check('junk OCR text identifies no sender', junk.matchedSender === '');

// A named sender skips identification: the digest already named it,
// so no Gemini call is spent naming it again.
stubs.ocrText = 'Capital One\nP.O. Box 85149\nRichmond, VA 23295-0001';
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '2124340221-036.jpg', copyBlob: () => ({}) },
  ],
};
stubs.geminiCalls = 0;
const named = h.ocrScanByFilename_('msg-id-3', '2124340221-036.jpg', false);
check('OCR tap for a named sender skips identification', stubs.geminiCalls === 0);
check('OCR tap for a named sender leaves the name blank', named.matchedSender === '');

// There is no hardcoded company directory left to match against.
check('no hardcoded company directory exists', h.KNOWN_SENDER_DIRECTORY === undefined);

finish('fix 2 (AI sender identification)');
