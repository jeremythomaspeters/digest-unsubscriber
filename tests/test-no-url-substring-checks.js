// Regression guard for CodeQL js/incomplete-url-substring-sanitization.
// CodeQL flags any substring check (indexOf / includes / startsWith /
// endsWith) whose literal contains a domain on a common TLD or an http(s)
// URL — even in test assertions and stubs (alerts #9-#12, Dec 29, 2026,
// and the follow-up sweep, Dec 31, 2026). To check a URL, use a path
// fragment ('/contact'), a plain word ('Amazon'), or parse the host with
// new URL(u).hostname. This test scans the test sources themselves, so a
// future domain literal in a substring check fails here instead of on
// the next CodeQL scan.
//
// Run with: node tests/test-no-url-substring-checks.js
const fs = require('fs');
const path = require('path');
const h = require('./harness');
const { check, finish } = h;

const TEST_DIR = __dirname;
const files = fs.readdirSync(TEST_DIR)
  .filter((f) => f === 'harness.js' || (f.startsWith('test-') && f.endsWith('.js')))
  .sort();

// A domain on a common TLD inside a substring-check literal.
const DOMAIN_IN_CHECK = /(indexOf|includes|startsWith|endsWith)\(\s*['"][^'"]*[A-Za-z0-9-]+\.(com|org|net|edu|gov|mil|int|io|co|us|uk|de|info|biz|dev|app|me|tv|ai)[^'"]*['"]/;
// An http(s) URL (any TLD) inside a substring-check literal. The scheme
// alone does not count — CodeQL needs a domain after it, so a label like
// 'upgraded to https://' is fine and is not flagged here.
const URL_IN_CHECK = /(indexOf|includes|startsWith|endsWith)\(\s*['"][^'"]*https?:\/\/[A-Za-z0-9-][^'"]*['"]/;

const domainHits = [];
const urlHits = [];
for (const f of files) {
  const src = fs.readFileSync(path.join(TEST_DIR, f), 'utf8');
  if (DOMAIN_IN_CHECK.test(src)) domainHits.push(f);
  if (URL_IN_CHECK.test(src)) urlHits.push(f);
}
check('no substring check uses a domain literal in the tests', domainHits.length === 0);
if (domainHits.length) console.log('  files with a domain literal:', domainHits.join(', '));
check('no substring check uses an http(s) URL literal in the tests', urlHits.length === 0);
if (urlHits.length) console.log('  files with a URL literal:', urlHits.join(', '));

finish('no URL substring sanitization in the tests');
