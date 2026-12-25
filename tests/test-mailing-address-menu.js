// The saved name and address live in the ⋮ menu as "Mailing Address"
// now, not at the bottom of the digest card: the digest card is just
// the mailpieces, and the menu card is just the name and address.
// Run: node tests/test-mailing-address-menu.js
const h = require('./harness.js');
const { check, finish, allWidgets, allText, stubs } = h;

const digest = {
  counts: { mailpieces: 1, packages: 0 },
  mailpieces: [
    { senderName: 'AARP', isRealScan: false, hasExplicitSender: true, returnAddress: '' },
  ],
  packages: [],
};
const digestCard = h.buildDigestCard_(digest, { messageId: 'msg-1', subject: 'Your Daily Digest', from: 'email.informeddelivery.usps.com' });
check('digest card has no Saved Info section',
  !digestCard.sections.some((s) => (s.header || '').indexOf('Your Saved Info') === 0));
check('digest card has no Edit Name & Address button',
  !allWidgets(digestCard).some((w) => w.kind === 'textButton' && w.text === 'Edit Name & Address'));
check('digest card has no Set Name & Address button',
  !allWidgets(digestCard).some((w) => w.kind === 'textButton' && w.text === 'Set Name & Address'));

// No saved info yet: the menu card says so and offers to set it.
const noInfoCard = h.buildMailingAddressCard_();
check('mailing address card says no info saved yet',
  allText(noInfoCard).indexOf('No mailing info saved yet.') !== -1);
check('no info: Set Name & Address button present',
  allWidgets(noInfoCard).some((w) => w.kind === 'textButton' && w.text === 'Set Name & Address'));
check('no info: button opens the edit form',
  allWidgets(noInfoCard).some((w) => w.kind === 'textButton' && w.text === 'Set Name & Address' &&
    w.onClickAction && w.onClickAction.functionName === 'handleOpenEditProfile'));

// Saved info: the menu card shows it in the three-line form.
stubs.userProps.setProperty('DU_USER_NAME', 'Jeremy Peters');
stubs.userProps.setProperty('DU_USER_ADDRESS', '352 Valley Brook Rd APT C4, Ambler, PA 19002');
const savedCard = h.buildMailingAddressCard_();
stubs.userProps.deleteProperty('DU_USER_NAME');
stubs.userProps.deleteProperty('DU_USER_ADDRESS');
const savedWidget = allWidgets(savedCard).find((w) => w.topLabel && w.topLabel.indexOf('Saved Mailing Info') === 0);
check('saved info shown on the menu card', !!savedWidget);
check('saved info is the three-line form',
  savedWidget && savedWidget.text === 'Jeremy Peters\n352 Valley Brook Rd APT C4\nAmbler, PA 19002');
check('saved info: Edit Name & Address button present',
  allWidgets(savedCard).some((w) => w.kind === 'textButton' && w.text === 'Edit Name & Address'));

// The ⋮ menu handler pushes the card.
const resp = h.handleOpenMailingAddressCard({});
const pushed = resp.navigation.pushed;
check('menu handler opens a card', !!pushed);
check('menu card is titled Mailing Address',
  pushed && pushed.header.title === 'Mailing Address');

finish('mailing address menu');
