// An outbound package must not show up as a mailpiece: its block
// carries a "FROM:" line followed by the tracking-number link, and the
// fallback FROM regex used to read the number as a sender name — so the
// package appeared as an "Advertiser Campaign" piece with an Opt out
// button and inflated the mailpiece count. (Seen on the Nov 14, 2026
// digest: outbound tracking 9405530109355624344204 listed as a second
// mailpiece next to the real UHC envelope scan.)
// Run: node tests/test-outbound-package-not-mailpiece.js
const h = require('./harness.js');
const { check, finish, allWidgets } = h;

const TRACKING = '9405530109355624344204';
const outboundBlock = [
  '<div class="packages">',
  '  <p>Awaiting From Sender</p>',
  '  <p>No packages are available to display.</p>',
  '</div>',
  '<div class="outbound">',
  '  <p>Outbound</p>',
  '  <p>FROM: <a href="https://tools.usps.com/go/TrackConfirmAction?tLabels=' + TRACKING + '">' + TRACKING + '</a></p>',
  '  <p>Estimated Delivery on: Monday, Nov 16</p>',
  '</div>',
].join('\n');

// The sample digest plus the outbound block, as the real digest lays out.
const html = h.getSampleDigestHtml_().replace('</body></html>', outboundBlock + '\n</body></html>');
const digest = h.testParseDigestHtml(html);
check('outbound block adds no mailpiece', digest.mailpieces.length === 4);
check('no piece is named the tracking number',
  !digest.mailpieces.some((p) => p.senderName === TRACKING));
check('no piece has a bare-number sender name',
  !digest.mailpieces.some((p) => /^\d{10,}$/.test(String(p.senderName || '').replace(/[\s-]/g, ''))));

const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('card subtitle still counts only real mailpieces',
  card.header.subtitle === '4 mailpieces');
const optOutButtons = allWidgets(card).filter((w) => w.kind === 'textButton' && w.onClickAction &&
  w.onClickAction.functionName === 'handleOptOutClick');
check('no Opt out button for the tracking number',
  !optOutButtons.some((b) => b.onClickAction.parameters.senderName === TRACKING));

// An outbound block on its own creates nothing at all.
const outboundOnly = h.testParseDigestHtml('<html><body>' + outboundBlock + '</body></html>');
check('outbound-only digest parses to 0 mailpieces', outboundOnly.mailpieces.length === 0);

// Positive control: a fallback FROM with a real name still works.
const named = h.testParseDigestHtml('<html><body><p>FROM: Acme Corp</p><img src="cid:123456789012-036.jpg" alt="Envelope"></body></html>');
check('fallback FROM with a real name still parses',
  named.mailpieces.length === 1 && named.mailpieces[0].senderName === 'Acme Corp');

finish('outbound package not mailpiece');
