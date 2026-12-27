// A headline sentence is not a sender name: the Aug 31, 2026 digest
// (message id 1a057a698f61d01b, scan 4241576165-031.jpg) named its one
// mailpiece "That Means More Massive, Power-hungry Facilities in Our
// Towns, More Strain on Our Electric Grid, More Noise and Truck
// Traffic-and Fewer Protections for Our Air, Water, and Quality of
// Life. Pennsylvania Democratic Party" — the envelope's printed ad
// headline, with the real sender name tacked on at the end. The name
// should only be "Pennsylvania Democratic Party".
//
// Root cause, verified against Drive OCR's exact text for the scan
// (converted Doc, read Dec 27, 2026, deleted after): the return
// address block is "Pennsylvania Democratic Party / 510 N Third
// Street / Harrisburg, PA 17101", and the line directly above the
// org name in OCR reading order is the headline sentence. The
// return-address fallback walks up collecting up to two name-like
// lines, and nothing stopped a thirty-word sentence from counting as
// one. The return address itself was right — "510 N Third Street,
// Harrisburg, PA 17101" — and stays right.
//
// Fix: a line with more than eight words or more than sixty
// characters is a headline sentence, not a name line — it ends the
// walk instead of joining the name — and a joined name over that
// length is rejected too. A stale cached headline name is
// re-identified on reopen, the way a stale "CPL" is.
// Run with: node tests/test-sender-name-headline-not-name.js
const h = require('./harness');
const { check, finish, stubs } = h;

// Drive OCR's exact text for the Aug 31 scan (4241576165-031.jpg).
const PA_DEMS_OCR = [
  'STACY GARRITY',
  '"WE HAVE A LOT OF CATCHING UP TO DO. BUT YOU KNOW WHAT? WE NEED TO DEREGULATE."',
  "STACY GARRITY IS PENNSYLVANIA'S #1 FAN OF DATA CENTERS. She wants to",
  'aggressively expand development without guardrails and build data centers across rural Pennsylvania.1',
  'That means more massive, power-hungry facilities in our towns, more strain on our electric grid, more noise and truck traffic-and fewer protections for our air, water, and quality of life.',
  'Pennsylvania Democratic Party',
  '510 N Third Street Harrisburg, PA 17101 www.padems.org',
  'T486 P1 96358',
  'JSP26042',
  'Paid for and Authorized by the Pennsylvania Democratic Party',
  'JEREMY PETERS',
  '352 VALLEY BROOK RD APT C4',
  'AMBLER PA 19002-4343',
  'CHECK THE FACTS: 1. PA Press Club Luncheon, 1/12/26; Facebook, @GarrityforPA, 8/13/25; Big K Morning Show, KDKA, 8/19/25, The Dom Giordano Program, WPHT, 9/18/25.',
  'Non-Profit Org U.S. Postage PAID',
  'PA Democratic',
  'Party',
  'STACY GARRITY IS ROOTING FOR MORE AI AND MORE DATA CENTERS.',
  "SHE'S NOT FOR US.",
].join('\n');

const LONG_NAME = 'That Means More Massive, Power-hungry Facilities in Our Towns, More Strain on Our Electric Grid, More Noise and Truck Traffic-and Fewer Protections for Our Air, Water, and Quality of Life. Pennsylvania Democratic Party';

// The fallback reads only the org name off the envelope.
check('fallback names the sender, not its headline',
  h.senderNameFromReturnAddress_(PA_DEMS_OCR) === 'Pennsylvania Democratic Party');

// The return address is unchanged and correct.
check('return address is still the sender address',
  h.extractReturnAddressFromOcrText_(PA_DEMS_OCR) === '510 N Third Street, Harrisburg, PA 17101');

// The length rule itself: short names pass, sentences do not.
check('short org names are not overlong',
  h.isOverlongName_('Pennsylvania Democratic Party') === false
  && h.isOverlongName_('Community Ambulance Association of Ambler') === false
  && h.isOverlongName_('The Humane Society of the United States') === false);
check('a headline sentence is overlong',
  h.isOverlongName_('That means more massive, power-hungry facilities in our towns, more strain on our electric grid, more noise and truck traffic-and fewer protections for our air, water, and quality of life.') === true);
check('nine words is overlong, eight is not',
  h.isOverlongName_('One two three four five six seven eight nine') === true
  && h.isOverlongName_('One two three four five six seven eight') === false);
check('sixty-one characters is overlong, sixty is not',
  h.isOverlongName_('abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghi') === true
  && h.isOverlongName_('abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefgh') === false);

// End to end, fresh scan: Gemini names nothing (as in production),
// the fallback names the sender, and the nonprofit indicia flags it.
stubs.identifyReply = () => ({ companyName: '' });
stubs.ocrText = PA_DEMS_OCR;
stubs.fakeMessage = {
  getAttachments: () => [
    { getName: () => '4241576165-031.jpg', copyBlob: () => ({}) },
  ],
};
const fresh = h.ocrScanByFilename_('msg-padems-1', '4241576165-031.jpg', true);
check('fresh scan names the sender, not the headline',
  fresh.matchedSender === 'Pennsylvania Democratic Party');
check('fresh scan still flags the nonprofit indicia as junk',
  fresh.isNonprofit === true && fresh.isJunk === true);

// A stale cached headline name is cleared on reopen, without a
// second Drive OCR.
stubs.userCache._store.set('DU_OCR_msg-padems-2_4241576165-031.jpg', JSON.stringify({
  text: PA_DEMS_OCR,
  returnAddress: '510 N Third Street, Harrisburg, PA 17101',
  matchedSender: LONG_NAME,
  isJunk: true, isCurrentResident: false, isPrstStd: false, isNonprofit: true,
  junkReasons: [],
}));
stubs.identifyReply = () => ({ companyName: '' });
stubs.driveCreateCalls = 0;
const reopened = h.ocrScanByFilename_('msg-padems-2', '4241576165-031.jpg', true);
check('reopen clears the stale cached headline name',
  reopened.matchedSender === 'Pennsylvania Democratic Party' && stubs.driveCreateCalls === 0);
check('the cache no longer holds the headline name',
  h.getOcrCache_('msg-padems-2', '4241576165-031.jpg').matchedSender === 'Pennsylvania Democratic Party');

finish('a headline sentence is not a sender name');
