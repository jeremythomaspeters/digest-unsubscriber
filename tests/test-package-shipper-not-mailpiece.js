// A package shipper is not a mailpiece: the Oct 1, 2026 digest has
// 0 mailpieces and 1 inbound package, but the card showed "1 mailpiece"
// for POSTAL UNIFORMS DIRECT / GALLS. The package block's "FROM:"
// line sits after the mail section, and the parser read it as a
// mailpiece sender. The mail parse now stops at the packages section
// (<!-- START PACKAGES SECTION --><div id="packages-section">), so no
// package HTML can become a mailpiece. The sample digest's own
// packages block now mirrors the real shape, with a FROM: shipper
// line, so it exercises the cut on every parse.
// Run with: node tests/test-package-shipper-not-mailpiece.js
const h = require('./harness');
const { check, finish, allText } = h;

// The sample digest still parses to its 4 real mailpieces, and the
// shipper in its packages block never becomes a fifth.
const digest = h.testParseDigestHtml();
check('sample still parses to 4 mailpieces', digest.mailpieces.length === 4);
check('sample shipper is not a mailpiece',
  !digest.mailpieces.some((p) => p.senderName === 'USPS Ground Advantage'));
const card = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('sample card still says 4 mailpieces', card.header.subtitle === '4 mailpieces');
check('sample card never shows the shipper name',
  allText(card).indexOf('USPS Ground Advantage') === -1);

// The Oct 1 shape: 0 mailpieces, 1 package, shipper FROM: line.
const oct1 = h.testParseDigestHtml([
  '<html><body>',
  '<p>You have <span id="total-mailpieces">0</span> mailpiece(s) and <span id="total-packages">1</span> inbound package(s) arriving soon.</p>',
  '<!-- END MAIL SECTION --><!-- START PACKAGES SECTION -->',
  '<div id="packages-section" style="display: block">',
  '  <p>FROM: <b><span id="pra-shipper-name-id">POSTAL UNIFORMS DIRECT / GALLS</span></b></p>',
  '  <p>Tracking: <a href="#">9200190168798926815441</a></p>',
  '</div>',
  '</body></html>',
].join('\n'));
check('Oct 1 digest parses to 0 mailpieces', oct1.mailpieces.length === 0);
check('Oct 1 shipper is not a mailpiece',
  !oct1.mailpieces.some((p) => p.senderName.indexOf('POSTAL UNIFORMS DIRECT') !== -1));
const oct1Card = h.buildDigestCard_(oct1, { messageId: 'msg-oct1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('Oct 1 card says 0 mailpieces', oct1Card.header.subtitle === '0 mailpieces');
check('Oct 1 card says no mailpieces in this digest',
  allText(oct1Card).indexOf('No mailpieces in this digest.') !== -1);

// Negative control: the shipper FROM: line on its own, with no
// packages-section marker to cut at, IS read as a sender — the line
// is a live trap, and the section cut is what stops it.
const bare = h.testParseDigestHtml([
  '<html><body>',
  '<p>You have <span id="total-mailpieces">0</span> mailpiece(s) and <span id="total-packages">1</span> inbound package(s) arriving soon.</p>',
  '<div>',
  '  <p>FROM: <b><span id="pra-shipper-name-id">POSTAL UNIFORMS DIRECT / GALLS</span></b></p>',
  '  <p>Tracking: <a href="#">9200190168798926815441</a></p>',
  '</div>',
  '</body></html>',
].join('\n'));
check('without the packages-section cut the shipper line would be a mailpiece',
  bare.mailpieces.some((p) => p.senderName === 'POSTAL UNIFORMS DIRECT / GALLS'));

finish('a package shipper is not a mailpiece');
