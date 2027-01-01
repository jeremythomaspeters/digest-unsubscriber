// Shared stub harness for the Digest Unsubscriber node tests.
//
// NOTE: no 'use strict' here on purpose — Code.gs is loaded with a direct
// eval, and its function declarations only land in this module's scope in
// sloppy mode, which is how the tests below reach them.
const fs = require('fs');
const path = require('path');

const CODE_PATH = path.join(__dirname, '..', 'Code.gs');
const src = fs.readFileSync(CODE_PATH, 'utf8');

// --- tiny check helper shared by the tests ---
let checks = 0;
let failures = 0;
function check(name, cond) {
  checks++;
  if (cond) {
    console.log('PASS:', name);
  } else {
    failures++;
    console.log('FAIL:', name);
  }
}
function finish(label) {
  console.log(`\n${label}: ${checks - failures}/${checks} checks passed`);
  if (failures) process.exitCode = 1;
}

// --- CardService stub (records everything the code builds) ---
function makeWidget(kind) {
  const w = { kind };
  const chain = (fn) => (...args) => { fn(...args); return w; };
  w.setText = chain((t) => { w.text = t; });
  w.setTitle = chain((t) => { w.title = t; });
  w.setSubtitle = chain((s) => { w.subtitle = s; });
  w.setHint = chain((h) => { w.hint = h; });
  w.setFieldName = chain((n) => { w.fieldName = n; });
  w.setValue = chain((v) => { w.value = v; });
  w.setMultiline = chain((b) => { w.multiline = b; });
  w.setTopLabel = chain((t) => { w.topLabel = t; });
  w.setWrapText = chain((b) => { w.wrapText = b; });
  w.setTextButtonStyle = chain((s) => { w.style = s; });
  w.setOnClickAction = chain((a) => { w.onClickAction = a; });
  w.setType = chain((t) => { w.type = t; });
  w.addItem = chain((text, value, selected) => { (w.items = w.items || []).push({ text: text, value: value, selected: !!selected }); });
  w.setComposeAction = chain((a, t) => { w.composeAction = a; w.composeType = t; });
  w.setOpenLink = chain((l) => { w.openLink = l; });
  w.setImageUrl = chain((u) => { w.imageUrl = u; });
  w.setAltText = chain((t) => { w.altText = t; });
  w.setButton = chain((b) => { w.button = b; });
  w.addButton = chain((b) => { (w.buttons = w.buttons || []).push(b); });
  return w;
}
function makeSection() {
  const s = { kind: 'section', widgets: [], header: '' };
  s.setHeader = (h) => { s.header = h; return s; };
  s.addWidget = (w) => { s.widgets.push(w); return s; };
  return s;
}
function makeBuilder() {
  const b = { kind: 'builder', sections: [], header: null };
  b.setHeader = (h) => { b.header = h; return b; };
  b.addSection = (s) => { b.sections.push(s); return b; };
  b.build = () => b;
  return b;
}
function makeAction() {
  const a = {};
  a.setFunctionName = (n) => { a.functionName = n; return a; };
  a.setParameters = (p) => { a.parameters = p; return a; };
  return a;
}
function makeNavigation() {
  const n = { pushed: null, updated: null, popped: false };
  n.pushCard = (c) => { n.pushed = c; return n; };
  n.updateCard = (c) => { n.updated = c; return n; };
  n.popCard = () => { n.popped = true; return n; };
  n.popToRoot = () => { n.poppedToRoot = true; return n; };
  return n;
}
global.CardService = {
  newCardBuilder: () => makeBuilder(),
  newCardHeader: () => {
    const h = {};
    h.setTitle = (t) => { h.title = t; return h; };
    h.setSubtitle = (s) => { h.subtitle = s; return h; };
    return h;
  },
  newCardSection: () => makeSection(),
  newTextParagraph: () => makeWidget('textParagraph'),
  newTextInput: () => makeWidget('textInput'),
  newSelectionInput: () => makeWidget('selectionInput'),
  newTextButton: () => makeWidget('textButton'),
  newButtonSet: () => makeWidget('buttonSet'),
  newDecoratedText: () => makeWidget('decoratedText'),
  newImage: () => makeWidget('image'),
  newDivider: () => makeWidget('divider'),
  newAction: () => makeAction(),
  newOpenLink: () => {
    const l = {};
    l.setUrl = (u) => { l.url = u; return l; };
    return l;
  },
  newNavigation: () => makeNavigation(),
  newNotification: () => {
    const n = {};
    n.setText = (t) => { n.text = t; return n; };
    return n;
  },
  newActionResponseBuilder: () => {
    const r = {};
    r.setNavigation = (n) => { r.navigation = n; return r; };
    r.setNotification = (n) => { r.notification = n; return r; };
    r.build = () => r;
    return r;
  },
  newComposeActionResponseBuilder: () => {
    const r = {};
    r.setGmailDraft = (d) => { r.draft = d; return r; };
    r.build = () => r;
    return r;
  },
  TextButtonStyle: { FILLED: 'FILLED' },
  SelectionInputType: { CHECK_BOX: 'CHECK_BOX', RADIO_BUTTON: 'RADIO_BUTTON', DROPDOWN: 'DROPDOWN' },
  ComposedEmailType: { STANDALONE_DRAFT: 'STANDALONE_DRAFT' },
};

// --- PropertiesService stub (in-memory) ---
function makePropStore() {
  const store = new Map();
  return {
    _store: store,
    getProperty: (k) => (store.has(k) ? store.get(k) : ''),
    getProperties: () => { const o = {}; store.forEach((v, k) => { o[k] = v; }); return o; },
    setProperty: (k, v) => { store.set(k, v); },
    setProperties: (obj) => { Object.keys(obj).forEach((k) => store.set(k, obj[k])); },
    deleteProperty: (k) => { store.delete(k); },
  };
}
const userProps = makePropStore();
const scriptProps = makePropStore();
global.PropertiesService = {
  getUserProperties: () => userProps,
  getScriptProperties: () => scriptProps,
};

// --- CacheService stub (in-memory; records puts with TTL) ---
function makeCacheStore() {
  const store = new Map();
  const puts = [];
  return {
    _store: store,
    _puts: puts,
    get: (k) => (store.has(k) ? store.get(k) : null),
    put: (k, v, ttl) => { store.set(k, v); puts.push({ key: k, ttl }); },
    remove: (k) => { store.delete(k); },
  };
}
const userCache = makeCacheStore();
const scriptCache = makeCacheStore();
global.CacheService = {
  getUserCache: () => userCache,
  getScriptCache: () => scriptCache,
};

// --- UrlFetchApp stub (per-URL responses + Gemini reply) ---
const urlPages = new Map(); // url -> { code, text }
let geminiReply = null; // { email, sourceUrl, optOutPageUrl } or null (no candidate)
let identifyReply = null; // { companyName } or null, or a function (promptText) => reply
let geminiGroundingUrls = []; // URLs Google Search cited for the reply
let geminiCalls = 0;
const urlFetchCalls = [];
const urlFetchOptions = [];
global.UrlFetchApp = {
  fetch: (url, options) => {
    urlFetchCalls.push(String(url));
    urlFetchOptions.push(options || {});
    if (String(url).indexOf('/v1beta/models/') !== -1) {
      geminiCalls++;
      // Sender identification (OCR text -> company name) and the email
      // lookup share the Gemini endpoint: route by the prompt. The
      // identification prompt is plain extraction, no Search grounding.
      let promptText = '';
      try { promptText = JSON.parse((options && options.payload) || '{}').contents[0].parts[0].text || ''; } catch (e) { /* not JSON */ }
      if (promptText.indexOf('Identify the company that sent this piece of physical mail') !== -1) {
        const reply = typeof identifyReply === 'function' ? identifyReply(promptText) : identifyReply;
        const text = reply ? JSON.stringify(reply) : 'No company is named in this text.';
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            candidates: [{ content: { parts: [{ text }] } }],
          }),
        };
      }
      const reply = typeof geminiReply === 'function' ? geminiReply(promptText) : geminiReply;
      const text = reply
        ? JSON.stringify(reply)
        : 'No email is published for this company.';
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({
          candidates: [{
            content: { parts: [{ text }] },
            groundingMetadata: {
              groundingChunks: geminiGroundingUrls.map((u) => ({
                web: typeof u === 'string' ? { uri: u } : u,
              })),
            },
          }],
        }),
      };
    }
    const page = urlPages.get(String(url));
    if (page) return { getResponseCode: () => page.code, getContentText: () => page.text };
    // Drive export endpoint default: the OCR read goes through UrlFetchApp
    // (Drive.Files.export cannot send alt=media), so an unregistered
    // export URL answers with the stub OCR text.
    if (String(url).indexOf('/drive/v3/files/') !== -1 && String(url).indexOf('/export') !== -1) {
      return { getResponseCode: () => 200, getContentText: () => ocrText };
    }
    return { getResponseCode: () => 404, getContentText: () => '' };
  },
};

// --- GmailApp stub ---
let fakeMessage = null;
const createdDrafts = [];
global.GmailApp = {
  setCurrentMessageAccessToken: () => {},
  getMessageById: (id) => {
    if (!fakeMessage) throw new Error('No fake message configured for id ' + id);
    return fakeMessage;
  },
  createDraft: (recipient, subject, body) => {
    const draft = { recipient, subject, body };
    createdDrafts.push(draft);
    return draft;
  },
};

// --- Drive stub (OCR) ---
let ocrText = '';
let driveCreateCalls = 0;
let driveCreateError = null; // when set, Files.create throws new Error(this)
let driveRemoveCalls = 0;
global.Drive = {
  Files: {
    create: () => {
      driveCreateCalls++;
      if (driveCreateError) throw new Error(driveCreateError);
      return { id: 'doc-1' };
    },
    // No longer called by the code: Files.export cannot send alt=media,
    // so the OCR read goes through UrlFetchApp (see readOcrDocText_).
    export: () => ({ getDataAsString: () => ocrText }),
    remove: () => { driveRemoveCalls++; },
  },
};

// --- ScriptApp stub (OAuth token for the UrlFetchApp Drive export) ---
global.ScriptApp = {
  getOAuthToken: () => 'fake-token',
};

// --- Utilities stub (base64 for scan bytes; Code.gs has no other use
// of Utilities under test) ---
global.Utilities = {
  base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
};

global.Logger = { log: () => {} };

// --- Load Code.gs ---
eval(src + '\n;global.REGISTRIES = REGISTRIES;' +
  '\n;global.LOOKUP_GEMINI_URL = LOOKUP_GEMINI_URL;');
// Top-level consts in Code.gs don't land in this module's scope the way
// function declarations do, so they are captured onto global above, in
// the same eval, for the tests that need them.

// --- Helpers for the tests ---
function allWidgets(card) {
  const out = [];
  (card.sections || []).forEach((s) => {
    (s.widgets || []).forEach((w) => {
      out.push(w);
      (w.buttons || []).forEach((b) => out.push(b));
    });
  });
  return out;
}
function allText(card) {
  return allWidgets(card)
    .map((w) => [w.text, w.title, w.topLabel, w.header, (w.items || []).map((i) => i.text).join(' ')].filter(Boolean).join(' '))
    .join('\n');
}
function findButton(card, fnName) {
  return allWidgets(card).find((w) => w.kind === 'textButton' &&
    ((w.onClickAction && w.onClickAction.functionName === fnName) ||
     (w.composeAction && w.composeAction.functionName === fnName)));
}

module.exports = {
  check,
  finish,
  allWidgets,
  allText,
  findButton,
  stubs: {
    userProps,
    scriptProps,
    userCache,
    scriptCache,
    urlPages,
    urlFetchCalls,
    urlFetchOptions,
    get geminiReply() { return geminiReply; },
    set geminiReply(v) { geminiReply = v; },
    get identifyReply() { return identifyReply; },
    set identifyReply(v) { identifyReply = v; },
    get geminiGroundingUrls() { return geminiGroundingUrls; },
    set geminiGroundingUrls(v) { geminiGroundingUrls = v; },
    get geminiCalls() { return geminiCalls; },
    set geminiCalls(v) { geminiCalls = v; },
    get ocrText() { return ocrText; },
    set ocrText(v) { ocrText = v; },
    get driveCreateCalls() { return driveCreateCalls; },
    set driveCreateCalls(v) { driveCreateCalls = v; },
    get driveCreateError() { return driveCreateError; },
    set driveCreateError(v) { driveCreateError = v; },
    get driveRemoveCalls() { return driveRemoveCalls; },
    set driveRemoveCalls(v) { driveRemoveCalls = v; },
    get createdDrafts() { return createdDrafts; },
    set fakeMessage(m) { fakeMessage = m; },
  },
  // Functions under test, exported from the eval'd Code.gs.
  REGISTRIES,
  LOOKUP_GEMINI_URL,
  readOcrDocText_,
  identifySenderViaGemini_,
  identifyOcrSender_,
  geminiCallReady_,
  redactOwnDetailsFromOcrText_,
  redactOwnDetailsPerLine_,
  getUserProfile_,
  isShortTokenName_,
  isOverlongName_,
  isPostageWord_,
  isSentenceWord_,
  extendSenderNameFromOcrText_,
  lineIsOwnName_,
  nameHasOwnName_,
  nameHasSentenceWord_,
  isDoubledName_,
  isOwnStreet_,
  splitPersonName_,
  joinPersonName_,
  splitMailingAddress_,
  joinMailingAddress_,
  parseSecondaryUnit_,
  standardizeSecondaryUnit_,
  standardizeStreetLine_,
  readProfileFormInput_,
  senderNameFromReturnAddress_,
  senderAddressKey_,
  rememberSenderByAddress_,
  senderNameByAddress_,
  setOcrCache_,
  toTitleCase_,
  lookupCompanyEmail_,
  lookupCacheKey_,
  findCompanyEmailViaGemini_,
  findGeneralContactEmailViaGemini_,
  extractFallbackEmail_,
  cleanLookupEmail_,
  parseLookupJson_,
  parseGeminiLookupResponse_,
  isPlaceholderEmailDomain_,
  getUserEmail_,
  geminiHttpError_,
  usableLookupUrl_,
  isInformedDeliveryDigest_,
  extractReturnAddress_,
  identifyUnnamedScans_,
  ocrScanByFilename_,
  getLookupCache_,
  setLookupCache_,
  ocrScanByFilename_,
  extractReturnAddressFromOcrText_,
  getOcrCache_,
  getOcrSenderHint_,
  detectJunkIndicia_,
  testParseDigestHtml,
  getSampleDigestHtml_,
  buildDigestCard_,
  isUspsHouseSender_,
  buildSenderOptOutCard_,
  buildUnnamedSenderCard_,
  handleOptOutClick,
  buildOptOutEmailBody_,
  formatMailingAddress_,
  buildHomepageCard_,
  buildLookupCard_,
  buildMailingAddressCard_,
  buildAddressFormCard_,
  handleSaveProfileOnly,
  handleOpenRegistriesCard,
  handleOpenLookupCard,
  handleOpenMailingAddressCard,
  handleBulkOptOutClick,
  handleBulkBackToDigest,
  bulkRunTitle_,
  normalizeSelectedScans_,
  parseSelectedFilenamesParam_,
  handleSelectedOptOutClick,
  runBulkOptOut_,
  processBulkPiece_,
  buildBulkOptOutResultCard_,
  getBulkProcessed_,
  setBulkProcessed_,
};
