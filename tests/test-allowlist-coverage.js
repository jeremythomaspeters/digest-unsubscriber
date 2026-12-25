// Manifest allowlist coverage — Google requires the urlFetchWhitelist
// and openLinkUrlPrefixes for a versioned deployment, and once a
// whitelist is present, a fetch or link to anything not on it fails.
// So every fixed URL the add-on fetches or opens must be covered:
//
// - urlFetchWhitelist must cover the Drive export endpoint (OCR read)
//   and the Gemini API endpoint (email lookup).
// - openLinkUrlPrefixes must cover every directory webUrl (the opt-out
//   page buttons) and every registry URL (the Registries card).
//
// The email lookup no longer fetches company pages (option B, Dec 24):
// it is search-only. Its result pages are shown as links, and a lookup
// can return any company's page, so openLinkUrlPrefixes is just the
// match-all wildcard "*" — no hardcoded list (the user prefers the
// wildcard over the hardcoded list, Dec 24). Google's docs allow it when
// the functionality requires it, and warn it can prolong the add-on
// review. The editor does accept it — the user got the wildcard-only
// manifest to save Dec 24 (the earlier save failure was the Drive
// Services conflict / stale editor state, not the wildcard).
// The urlFetchWhitelist still covers only the two fixed endpoints the
// add-on fetches: the Drive export endpoint (OCR read) and the Gemini
// API (lookup). The coverage checks below still assert every directory
// and registry URL opens — via the wildcard — so removing it would fail
// loudly here instead of silently breaking a button.
//
// Run with: node tests/test-allowlist-coverage.js
const fs = require('fs');
const path = require('path');
const h = require('./harness');
const { check, finish, stubs } = h;

const manifest = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'appsscript.json'), 'utf8')
);

// Google's matching rule: the URL is identical to the prefix, or a
// child of it (starts with the prefix). The match-all wildcard "*"
// matches every URL.
function covers(prefixes, url) {
  return (prefixes || []).some((p) => p === '*' || url === p || url.indexOf(p) === 0);
}

// Google's prefix format rule: https://, a full domain, and a
// non-empty path — 'https://www.google.com/' is valid,
// 'https://www.google.com' is not. The match-all wildcard "*" is the
// documented exception for matching all links.
function validPrefix(p) {
  return p === '*' || /^https:\/\/[^\/]+\//.test(p || '');
}

const fetchList = manifest.urlFetchWhitelist || [];
const linkList = (manifest.addOns && manifest.addOns.common && manifest.addOns.common.openLinkUrlPrefixes) || [];

check('manifest has a urlFetchWhitelist', Array.isArray(manifest.urlFetchWhitelist) && fetchList.length > 0);
check('urlFetchWhitelist covers the Drive export endpoint',
  covers(fetchList, 'https://www.googleapis.com/drive/v3/files/'));
check('urlFetchWhitelist covers the Gemini API',
  covers(fetchList, 'https://generativelanguage.googleapis.com/'));
check('every urlFetchWhitelist prefix is a valid https:// prefix with a non-empty path',
  fetchList.every(validPrefix));

// The OCR read's real fetch URL, taken from the code path itself.
stubs.urlFetchCalls.length = 0;
h.readOcrDocText_('doc-1');
const exportCall = stubs.urlFetchCalls.find((u) => u.indexOf('/export') !== -1);
check('OCR read fetches a URL the urlFetchWhitelist covers',
  !!exportCall && covers(fetchList, exportCall));

check('Gemini lookup URL is covered by the urlFetchWhitelist',
  covers(fetchList, h.LOOKUP_GEMINI_URL));

check('openLinkUrlPrefixes covers the Giant opt-out page',
  covers(linkList, 'https://giantfoodstores.com/privacy-center'));
check('openLinkUrlPrefixes covers the Ambler Ambulance site',
  covers(linkList, 'https://amblerambulance.org/'));

const uncoveredWebUrls = (h.KNOWN_SENDER_DIRECTORY || [])
  .filter((entry) => entry.webUrl)
  .map((entry) => entry.webUrl)
  .filter((url) => !covers(linkList, url));
check('every directory webUrl is covered by openLinkUrlPrefixes',
  uncoveredWebUrls.length === 0);

const uncoveredRegistryUrls = (h.REGISTRIES || [])
  .map((entry) => entry.url)
  .filter((url) => !covers(linkList, url));
check('every registry URL is covered by openLinkUrlPrefixes',
  uncoveredRegistryUrls.length === 0);

check('every openLinkUrlPrefixes entry is a valid https:// prefix with a non-empty path',
  linkList.every(validPrefix));

check('openLinkUrlPrefixes includes the match-all wildcard for lookup-found pages',
  linkList.indexOf('*') !== -1);

check('openLinkUrlPrefixes is only the wildcard, no hardcoded list',
  linkList.length === 1 && linkList[0] === '*');

finish('manifest allowlist coverage');
